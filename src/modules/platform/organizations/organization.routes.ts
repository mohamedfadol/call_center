import bcrypt from "bcryptjs";
import { PLATFORM_ONLY } from "../../rbac/permission-catalog";
import { permissions, grants } from "./tenant-rbac.defaults";
import { Router } from "express";
import { z } from "zod";
import prisma from "../../../../shared/prisma";
import {
  platformAuth,
  requirePlatformPermission,
  PlatformRequest,
} from "../auth/platform-auth.middleware";
import type { OrganizationStatus } from "../../../../generated/prisma/client";
const router = Router();
const statuses = z.enum(["ACTIVE", "PENDING", "SUSPENDED", "REJECTED"]);
const query = z.object({
  search: z.string().trim().max(150).default(""),
  status: statuses.optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(20),
});
const select = {
  id: true,
  name: true,
  slug: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { users: true, channelAccounts: true } },
} as const;
const permission = (action: string) =>
  requirePlatformPermission("platform.organizations." + action);
router.use(platformAuth, permission("view"));
router.get("/", async (req, res) => {
  const parsed = query.safeParse(req.query);
  if (!parsed.success) {
    res.status(422).json({ success: false, code: "INVALID_QUERY" });
    return;
  }
  const { search, status, page, perPage } = parsed.data;
  const where = {
    ...(status ? { status } : {}),
    ...(search
      ? { OR: [{ name: { contains: search } }, { slug: { contains: search } }] }
      : {}),
  };
  const [items, total, groups] = await prisma.$transaction([
    prisma.organization.findMany({
      where,
      select,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * perPage,
      take: perPage,
    }),
    prisma.organization.count({ where }),
    prisma.organization.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);
  res.json({ success: true, data: { items, total, page, perPage, groups } });
});

const fields = z.object({
  name: z.string().trim().min(2).max(150),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2)
    .max(100)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
});
const adminFields = z.object({
  name: z.string().trim().min(2).max(150),
  email: z.email().trim().toLowerCase().max(191),
  password: z
    .string()
    .min(12)
    .refine((v) => Buffer.byteLength(v, "utf8") <= 72),
});
const createFields = fields.extend({ admin: adminFields });
router.post("/", permission("create"), async (req: PlatformRequest, res) => {
  const parsed = createFields.safeParse(req.body);
  if (!parsed.success) {
    res
      .status(422)
      .json({
        success: false,
        code: "INVALID_INPUT",
        message: "Check organization and administrator fields.",
      });
    return;
  }
  const { name, slug, admin } = parsed.data;
  const passwordHash = await bcrypt.hash(admin.password, 12);
  const result = await prisma.$transaction(
    async (tx) => {
      const org = await tx.organization.create({
        data: { name, slug, status: "PENDING" },
      });
      await tx.permission.createMany({
        data: permissions,
        skipDuplicates: true,
      });
      const records = await tx.permission.findMany({
        where: { key: { in: permissions.map((p) => p.key) } },
      });
      const ids = new Map(records.map((p) => [p.key, p.id]));
      let adminRoleId = "";
      for (const [roleName, keys] of Object.entries(grants)) {
        const role = await tx.role.create({
          data: {
            organizationId: org.id,
            name: roleName,
            description: "Default tenant role: " + roleName,
          },
        });
        if (roleName === "ADMIN") adminRoleId = role.id;
        await tx.rolePermission.createMany({
          data: keys
            .filter((key) => !PLATFORM_ONLY.has(key))
            .map((key) => {
              const permissionId = ids.get(key);
              if (!permissionId)
                throw new Error("Missing tenant permission: " + key);
              return { roleId: role.id, permissionId };
            }),
        });
      }
      const user = await tx.user.create({
        data: {
          organizationId: org.id,
          name: admin.name,
          email: admin.email,
          passwordHash,
          role: "SUPER_ADMIN",
          status: "PENDING",
        },
        select: { id: true, name: true, email: true, status: true },
      });
      await tx.userRoleAssignment.create({
        data: { organizationId: org.id, userId: user.id, roleId: adminRoleId },
      });
      await tx.platformAuditLog.create({
        data: {
          platformUserId: req.platformUser!.id,
          action: "organization.create",
          entityType: "Organization",
          entityId: org.id,
          metadata: { name, slug, adminId: user.id },
        },
      });
      return { organization: org, admin: user };
    },
    { timeout: 60000 },
  );
  res.status(201).json({ success: true, data: result });
});
router.patch(
  "/:id",
  permission("update"),
  async (req: PlatformRequest, res) => {
    const id = z.uuid().safeParse(req.params.id),
      body = fields.safeParse(req.body);
    if (!id.success || !body.success) {
      res.status(422).json({ success: false, code: "INVALID_INPUT" });
      return;
    }
    const result = await prisma.$transaction(async (tx) => {
      const old = await tx.organization.findUnique({ where: { id: id.data } });
      if (!old) return null;
      const org = await tx.organization.update({
        where: { id: id.data },
        data: body.data,
      });
      await tx.platformAuditLog.create({
        data: {
          platformUserId: req.platformUser!.id,
          action: "organization.update",
          entityType: "Organization",
          entityId: org.id,
          metadata: {
            before: { name: old.name, slug: old.slug },
            after: body.data,
          },
        },
      });
      return org;
    });
    if (!result) {
      res.status(404).json({ success: false, code: "NOT_FOUND" });
      return;
    }
    res.json({ success: true, data: result });
  },
);
router.get("/:id/users", permission("users.view"), async (req, res) => {
  const id = z.uuid().safeParse(req.params.id),
    q = query.safeParse(req.query);
  if (!id.success || !q.success) {
    res.status(422).json({ success: false, code: "INVALID_INPUT" });
    return;
  }
  const { page, perPage, search } = q.data;
  const where = {
    organizationId: id.data,
    ...(search
      ? {
          OR: [{ name: { contains: search } }, { email: { contains: search } }],
        }
      : {}),
  };
  const [items, total] = await prisma.$transaction([
    prisma.user.findMany({
      where,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
        emailVerifiedAt: true,
      },
      orderBy: { id: "asc" },
      skip: (page - 1) * perPage,
      take: perPage,
    }),
    prisma.user.count({ where }),
  ]);
  res.json({ success: true, data: { items, total, page, perPage } });
});

router.get("/:id", async (req, res) => {
  const item = await prisma.organization.findUnique({
    where: { id: req.params.id },
    select,
  });
  if (!item) {
    res.status(404).json({ success: false, code: "NOT_FOUND" });
    return;
  }
  res.json({ success: true, data: item });
});
router.get(
  "/:id/audit-logs",
  requirePlatformPermission("platform.audit.view"),
  async (req, res) => {
    const items = await prisma.platformAuditLog.findMany({
      where: { entityType: "Organization", entityId: req.params.id },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        action: true,
        metadata: true,
        createdAt: true,
        platformUser: { select: { name: true } },
      },
    });
    res.json({ success: true, data: items });
  },
);
const transitions: {
  action: string;
  from: OrganizationStatus;
  to: OrganizationStatus;
}[] = [
  { action: "approve", from: "PENDING", to: "ACTIVE" },
  { action: "reject", from: "PENDING", to: "REJECTED" },
  { action: "suspend", from: "ACTIVE", to: "SUSPENDED" },
  { action: "activate", from: "SUSPENDED", to: "ACTIVE" },
];
for (const { action, from, to } of transitions) {
  router.post(
    "/:id/" + action,
    permission(action),
    async (req: PlatformRequest, res) => {
      const body = z
        .object({ reason: z.string().trim().min(3).max(500) })
        .safeParse(req.body);
      if (!body.success) {
        res.status(422).json({ success: false, code: "REASON_REQUIRED" });
        return;
      }
      const id = z.uuid().safeParse(req.params.id);
      if (!id.success) {
        res.status(422).json({ success: false, code: "INVALID_ID" });
        return;
      }
      const result = await prisma.$transaction(async (tx) => {
        const changed = await tx.organization.updateMany({
          where: { id: id.data, status: from },
          data: { status: to },
        });
        if (!changed.count) return false;
        await tx.platformAuditLog.create({
          data: {
            platformUserId: req.platformUser!.id,
            action: "organization." + action,
            entityType: "Organization",
            entityId: id.data,
            metadata: { from, to, reason: body.data.reason },
          },
        });
        return true;
      });
      if (!result) {
        res
          .status(409)
          .json({ success: false, code: "INVALID_STATUS_OR_NOT_FOUND" });
        return;
      }
      res.json({ success: true, data: { id: id.data, status: to } });
    },
  );
}
export default router;
