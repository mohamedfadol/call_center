import { Router } from "express";
import { z } from "zod";
import prisma from "../../../../shared/prisma";
import {
  platformAuth,
  requirePlatformPermission,
  PlatformRequest,
} from "../auth/platform-auth.middleware";
const router = Router();
const perm = (a: string) =>
  requirePlatformPermission("platform.registrations." + a);
const status = z.enum([
  "PENDING_EMAIL_VERIFICATION",
  "PENDING_APPROVAL",
  "APPROVED",
  "REJECTED",
  "ARCHIVED",
]);
const fields = z.object({
  organizationName: z.string().trim().min(2).max(150),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2)
    .max(100)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  adminName: z.string().trim().min(2).max(150),
  email: z.email().trim().toLowerCase().max(191),
  priceId: z.uuid(),
});
const include = {
  price: { include: { plan: { select: { name: true } } } },
} as const;
router.use(platformAuth, perm("view"));
router.get("/", async (req, res) => {
  const q = z
    .object({
      search: z.string().max(150).default(""),
      status: status.optional(),
      page: z.coerce.number().int().min(1).max(100000).default(1),
    })
    .safeParse(req.query);
  if (!q.success) {
    res.status(422).json({ success: false, code: "INVALID_QUERY" });
    return;
  }
  const { search, status: s, page } = q.data;
  const where = {
    ...(s ? { status: s } : { status: { not: "ARCHIVED" as const } }),
    ...(search
      ? {
          OR: [
            { organizationName: { contains: search } },
            { email: { contains: search } },
            { slug: { contains: search } },
          ],
        }
      : {}),
  };
  const [items, total, groups] = await prisma.$transaction([
    prisma.organizationRegistration.findMany({
      where,
      include,
      skip: (page - 1) * 20,
      take: 20,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    }),
    prisma.organizationRegistration.count({ where }),
    prisma.organizationRegistration.groupBy({
      by: ["status"],
      _count: { _all: true },
    }),
  ]);
  res.json({ success: true, data: { items, total, groups } });
});
router.get("/options", async (_req, res) => {
  res.json({
    success: true,
    data: await prisma.subscriptionPlanPrice.findMany({
      where: { status: "ACTIVE", plan: { status: "ACTIVE" } },
      include: { plan: { select: { name: true } } },
    }),
  });
});
router.get("/:id", async (req, res) => {
  const item = await prisma.organizationRegistration.findUnique({
    where: { id: req.params.id },
    include,
  });
  if (!item) {
    res.status(404).json({ success: false, code: "NOT_FOUND" });
    return;
  }
  res.json({ success: true, data: item });
});
router.get("/:id/history", perm("history"), async (req, res) => {
  res.json({
    success: true,
    data: await prisma.platformAuditLog.findMany({
      where: {
        entityType: "OrganizationRegistration",
        entityId: req.params.id,
      },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        action: true,
        metadata: true,
        createdAt: true,
        platformUser: { select: { name: true } },
      },
    }),
  });
});
router.post("/", perm("create"), async (req: PlatformRequest, res) => {
  const p = fields.safeParse(req.body);
  if (!p.success) {
    res.status(422).json({ success: false, code: "INVALID_INPUT" });
    return;
  }
  const item = await prisma.$transaction(
    async (tx) => {
      if (
        !(await tx.subscriptionPlanPrice.findFirst({
          where: {
            id: p.data.priceId,
            status: "ACTIVE",
            plan: { status: "ACTIVE" },
          },
        }))
      )
        return null;
      if (await tx.organization.findUnique({ where: { slug: p.data.slug } }))
        return null;
      if (
        await tx.organizationRegistration.findFirst({
          where: {
            slug: p.data.slug,
            status: { notIn: ["ARCHIVED", "REJECTED"] },
          },
        })
      )
        return null;
      const row = await tx.organizationRegistration.create({ data: p.data });
      await tx.platformAuditLog.create({
        data: {
          platformUserId: req.platformUser!.id,
          entityType: "OrganizationRegistration",
          entityId: row.id,
          action: "registration.create",
        },
      });
      return row;
    },
    { isolationLevel: "Serializable" },
  );
  if (!item) {
    res.status(409).json({ success: false, code: "SLUG_OR_PRICE_UNAVAILABLE" });
    return;
  }
  res.status(201).json({ success: true, data: item });
});
router.patch("/:id", perm("update"), async (req: PlatformRequest, res) => {
  const p = fields.safeParse(req.body);
  if (!p.success) {
    res.status(422).json({ success: false, code: "INVALID_INPUT" });
    return;
  }
  const ok = await prisma.$transaction(
    async (tx) => {
      if (
        !(await tx.subscriptionPlanPrice.findFirst({
          where: {
            id: p.data.priceId,
            status: "ACTIVE",
            plan: { status: "ACTIVE" },
          },
        }))
      )
        return false;
      if (await tx.organization.findUnique({ where: { slug: p.data.slug } }))
        return false;
      if (
        await tx.organizationRegistration.findFirst({
          where: {
            id: { not: req.params.id },
            slug: p.data.slug,
            status: { notIn: ["ARCHIVED", "REJECTED"] },
          },
        })
      )
        return false;
      const r = await tx.organizationRegistration.updateMany({
        where: {
          id: req.params.id,
          status: { in: ["PENDING_EMAIL_VERIFICATION", "PENDING_APPROVAL"] },
        },
        data: {
          ...p.data,
          status: "PENDING_EMAIL_VERIFICATION",
          emailVerifiedAt: null,
        },
      });
      if (!r.count) return false;
      await tx.platformAuditLog.create({
        data: {
          platformUserId: req.platformUser!.id,
          entityType: "OrganizationRegistration",
          entityId: req.params.id,
          action: "registration.update",
        },
      });
      return true;
    },
    { isolationLevel: "Serializable" },
  );
  if (!ok) {
    res.status(409).json({ success: false, code: "UPDATE_NOT_ALLOWED" });
    return;
  }
  res.json({ success: true, data: { id: req.params.id } });
});
for (const action of ["approve", "reject", "archive"] as const) {
  const handler = async (
    req: PlatformRequest,
    res: import("express").Response,
  ) => {
    const p = z
      .object({ reason: z.string().trim().min(3).max(500) })
      .safeParse(req.body);
    if (!p.success) {
      res.status(422).json({ success: false, code: "REASON_REQUIRED" });
      return;
    }
    const ok = await prisma.$transaction(async (tx) => {
      const old = await tx.organizationRegistration.findUnique({
        where: { id: req.params.id },
      });
      if (!old) return false;
      const pending =
        old.status === "PENDING_EMAIL_VERIFICATION" ||
        old.status === "PENDING_APPROVAL";
      if (
        action === "approve" &&
        (old.status !== "PENDING_APPROVAL" || !old.emailVerifiedAt)
      )
        return false;
      if (action === "reject" && !pending) return false;
      if (action === "archive" && !pending && old.status !== "REJECTED")
        return false;
      const to =
        action === "approve"
          ? "APPROVED"
          : action === "reject"
            ? "REJECTED"
            : "ARCHIVED";
      const r = await tx.organizationRegistration.updateMany({
        where: { id: old.id, status: old.status, updatedAt: old.updatedAt },
        data: { status: to },
      });
      if (!r.count) return false;
      await tx.platformAuditLog.create({
        data: {
          platformUserId: req.platformUser!.id,
          entityType: "OrganizationRegistration",
          entityId: old.id,
          action: "registration." + action,
          metadata: { from: old.status, to, reason: p.data.reason },
        },
      });
      return true;
    });
    if (!ok) {
      res.status(409).json({ success: false, code: "INVALID_TRANSITION" });
      return;
    }
    res.json({ success: true, data: { id: req.params.id } });
  };
  if (action === "archive") router.delete("/:id", perm("delete"), handler);
  else router.post("/:id/" + action, perm(action), handler);
}
export default router;
