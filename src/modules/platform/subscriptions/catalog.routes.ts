import type { Prisma } from "../../../../generated/prisma/client";
import { Router } from "express";
import { z } from "zod";
import prisma from "../../../../shared/prisma";
import {
  platformAuth,
  requirePlatformPermission,
  type PlatformRequest,
} from "../auth/platform-auth.middleware";
const router = Router();
router.use(platformAuth);
const perm = (s: string) => requirePlatformPermission("platform." + s);
const code = z
  .string()
  .trim()
  .regex(/^[a-z][a-z0-9_]{0,99}$/);
const fields = z.object({
  name: z.string().trim().min(1).max(150),
  description: z.string().trim().max(500).nullable().optional(),
});
const plan = fields.extend({
  code,
  sortOrder: z.number().int().min(0).max(100000).default(0),
});
const feature = fields.extend({
  code,
  valueType: z.enum(["BOOLEAN", "LIMIT"]),
});
const query = z.object({
  search: z.string().max(150).default(""),
  status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(20),
});
const id = z.string().uuid();
const include = {
  features: { include: { feature: true } },
  prices: { where: { status: { not: "ARCHIVED" as const } } },
} as const;
class CatalogError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
function fail(status: number, message: string): never {
  throw new CatalogError(status, message);
}
async function audit(
  tx: Prisma.TransactionClient,
  req: PlatformRequest,
  action: string,
  entityType: string,
  entityId: string,
  metadata?: Prisma.InputJsonValue,
) {
  await tx.platformAuditLog.create({
    data: {
      platformUserId: req.platformUser!.id,
      action,
      entityType,
      entityId,
      metadata,
    },
  });
}
router.get("/plans", perm("plans.view"), async (req, res) => {
  const q = query.parse(req.query);
  const where = {
    status: q.status,
    OR: [{ name: { contains: q.search } }, { code: { contains: q.search } }],
  };
  const [items, total] = await prisma.$transaction([
    prisma.subscriptionPlan.findMany({
      where,
      include,
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      skip: (q.page - 1) * q.perPage,
      take: q.perPage,
    }),
    prisma.subscriptionPlan.count({ where }),
  ]);
  res.json({
    success: true,
    data: { items, total, page: q.page, perPage: q.perPage },
  });
});
router.get("/plans/:id", perm("plans.view"), async (req, res) => {
  const item = await prisma.subscriptionPlan.findUnique({
    where: { id: id.parse(req.params.id) },
    include,
  });
  if (!item) fail(404, "Plan not found");
  res.json({ success: true, data: item });
});
router.get("/plans/:id/price-history", perm("plans.view"), async (req, res) => {
  const key = id.parse(req.params.id);
  const q = query.parse(req.query);
  const where = { planId: key };
  const [items, total] = await prisma.$transaction([
    prisma.subscriptionPlanPrice.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (q.page - 1) * q.perPage,
      take: q.perPage,
    }),
    prisma.subscriptionPlanPrice.count({ where }),
  ]);
  res.json({
    success: true,
    data: { items, total, page: q.page, perPage: q.perPage },
  });
});
router.get("/features", perm("features.view"), async (req, res) => {
  const q = query.parse(req.query);
  const where = {
    status: q.status,
    OR: [{ name: { contains: q.search } }, { code: { contains: q.search } }],
  };
  const [items, total] = await prisma.$transaction([
    prisma.subscriptionFeature.findMany({
      where,
      orderBy: { code: "asc" },
      skip: (q.page - 1) * q.perPage,
      take: q.perPage,
    }),
    prisma.subscriptionFeature.count({ where }),
  ]);
  res.json({
    success: true,
    data: { items, total, page: q.page, perPage: q.perPage },
  });
});
router.post(
  "/plans",
  perm("plans.create"),
  async (req: PlatformRequest, res) => {
    const body = plan.parse(req.body);
    const item = await prisma.$transaction(async (tx) => {
      const p = await tx.subscriptionPlan.create({ data: body });
      await audit(tx, req, "plan.create", "SubscriptionPlan", p.id);
      return p;
    });
    res.status(201).json({ success: true, data: item });
  },
);
router.post(
  "/features",
  perm("features.create"),
  async (req: PlatformRequest, res) => {
    const body = feature.parse(req.body);
    const item = await prisma.$transaction(async (tx) => {
      const f = await tx.subscriptionFeature.create({
        data: { ...body, status: "ACTIVE" },
      });
      await audit(tx, req, "feature.create", "SubscriptionFeature", f.id);
      return f;
    });
    res.status(201).json({ success: true, data: item });
  },
);
router.patch(
  "/features/:id",
  perm("features.update"),
  async (req: PlatformRequest, res) => {
    const key = id.parse(req.params.id);
    const body = fields.partial().strict().parse(req.body);
    const item = await prisma.$transaction(async (tx) => {
      const f = await tx.subscriptionFeature.update({
        where: { id: key },
        data: body,
      });
      await audit(tx, req, "feature.update", "SubscriptionFeature", key);
      return f;
    });
    res.json({ success: true, data: item });
  },
);
// Lock the plan row before all mutations, including publish, to serialize catalog changes.
async function lockDraft(tx: Prisma.TransactionClient, key: string) {
  const result = await tx.subscriptionPlan.updateMany({
    where: { id: key, status: "DRAFT" },
    data: { updatedAt: new Date() },
  });
  if (result.count !== 1) fail(409, "Only draft plans may be edited");
}
router.patch(
  "/plans/:id",
  perm("plans.update"),
  async (req: PlatformRequest, res) => {
    const key = id.parse(req.params.id);
    const body = fields
      .extend({ sortOrder: z.number().int().min(0).max(100000) })
      .partial()
      .strict()
      .parse(req.body);
    const item = await prisma.$transaction(async (tx) => {
      await lockDraft(tx, key);
      const p = await tx.subscriptionPlan.update({
        where: { id: key },
        data: body,
      });
      await audit(tx, req, "plan.update", "SubscriptionPlan", key);
      return p;
    });
    res.json({ success: true, data: item });
  },
);
const mappings = z
  .array(
    z.object({
      featureId: id,
      enabled: z.boolean(),
      limitValue: z.number().int().min(0).max(2147483647).nullable(),
    }),
  )
  .max(500);
router.put(
  "/plans/:id/features",
  perm("plans.update"),
  async (req: PlatformRequest, res) => {
    const key = id.parse(req.params.id);
    const rows = mappings.parse(req.body);
    if (new Set(rows.map((r) => r.featureId)).size !== rows.length)
      fail(400, "Duplicate features");
    await prisma.$transaction(async (tx) => {
      await lockDraft(tx, key);
      for (const r of rows) {
        const f = await tx.subscriptionFeature.findUnique({
          where: { id: r.featureId },
        });
        if (!f || f.status !== "ACTIVE") fail(400, "Invalid feature");
        if (
          f.valueType === "BOOLEAN" || !r.enabled
            ? r.limitValue !== null
            : r.limitValue === null || r.limitValue < 1
        )
          fail(400, "Invalid feature limit");
      }
      await tx.subscriptionPlanFeature.deleteMany({ where: { planId: key } });
      if (rows.length)
        await tx.subscriptionPlanFeature.createMany({
          data: rows.map((r) => ({ ...r, planId: key })),
        });
      await audit(tx, req, "plan.features.update", "SubscriptionPlan", key);
    });
    res.json({ success: true, data: null });
  },
);
const prices = z
  .array(
    z.object({
      billingInterval: z.enum(["MONTHLY", "ANNUAL"]),
      currency: z.string().regex(/^[A-Z]{3}$/),
      amount: z
        .string()
        .regex(/^\d{1,10}(\.\d{1,2})?$/)
        .refine((v) => Number(v) > 0),
    }),
  )
  .min(1)
  .max(20);
router.put(
  "/plans/:id/prices",
  perm("plans.update"),
  async (req: PlatformRequest, res) => {
    const key = id.parse(req.params.id);
    const rows = prices.parse(req.body);
    if (
      new Set(rows.map((r) => r.billingInterval + r.currency)).size !==
      rows.length
    )
      fail(400, "Duplicate prices");
    await prisma.$transaction(async (tx) => {
      await lockDraft(tx, key);
      const before = await tx.subscriptionPlanPrice.findMany({
        where: { planId: key, status: "DRAFT" },
      });
      const changes = [];
      for (const old of before) {
        const next = rows.find(
          (r) =>
            r.billingInterval === old.billingInterval &&
            r.currency === old.currency,
        );
        if (!next || !old.amount.equals(next.amount)) {
          await tx.subscriptionPlanPrice.update({
            where: { id: old.id },
            data: { status: "ARCHIVED" },
          });
          changes.push({ id: old.id, version: old.version, action: "archive" });
        }
      }
      for (const row of rows) {
        if (
          before.some(
            (old) =>
              old.billingInterval === row.billingInterval &&
              old.currency === row.currency &&
              old.amount.equals(row.amount),
          )
        )
          continue;
        const last = await tx.subscriptionPlanPrice.findFirst({
          where: {
            planId: key,
            billingInterval: row.billingInterval,
            currency: row.currency,
          },
          orderBy: { version: "desc" },
        });
        const created = await tx.subscriptionPlanPrice.create({
          data: {
            ...row,
            planId: key,
            version: (last?.version ?? 0) + 1,
            status: "DRAFT",
          },
        });
        changes.push({
          id: created.id,
          version: created.version,
          action: "create",
        });
      }
      await audit(tx, req, "plan.prices.update", "SubscriptionPlan", key, {
        changes,
      });
    });
    res.json({ success: true, data: null });
  },
);
router.post(
  "/plans/:id/publish",
  perm("plans.publish"),
  async (req: PlatformRequest, res) => {
    const key = id.parse(req.params.id);
    await prisma.$transaction(async (tx) => {
      await lockDraft(tx, key);
      const p = await tx.subscriptionPlan.findUniqueOrThrow({
        where: { id: key },
        include,
      });
      if (
        !p.prices.length ||
        p.prices.some((x) => Number(x.amount) <= 0) ||
        !p.features.some((x) => x.enabled) ||
        p.features.some(
          (x) =>
            x.enabled &&
            (x.feature.status !== "ACTIVE" ||
              (x.feature.valueType === "LIMIT"
                ? x.limitValue === null || x.limitValue < 1
                : x.limitValue !== null)),
        )
      )
        fail(409, "Valid prices and enabled features required");
      await tx.subscriptionPlanPrice.updateMany({
        where: { planId: key, status: "DRAFT" },
        data: { status: "ACTIVE" },
      });
      await tx.subscriptionPlan.update({
        where: { id: key },
        data: { status: "ACTIVE" },
      });
      await audit(tx, req, "plan.publish", "SubscriptionPlan", key);
    });
    res.json({ success: true, data: null });
  },
);
for (const action of ["archive", "unpublish"] as const) {
  router.post(
    "/plans/:id/" + action,
    perm("plans." + action),
    async (req: PlatformRequest, res) => {
      const key = id.parse(req.params.id);
      await prisma.$transaction(async (tx) => {
        const target = action === "archive" ? "ARCHIVED" : "DRAFT";
        const r = await tx.subscriptionPlan.updateMany({
          where: {
            id: key,
            status:
              action === "archive" ? { in: ["ACTIVE", "DRAFT"] } : "ACTIVE",
          },
          data: { status: target },
        });
        if (!r.count) fail(409, "Invalid plan state");
        await tx.subscriptionPlanPrice.updateMany({
          where: { planId: key, status: { not: "ARCHIVED" } },
          data: { status: target },
        });
        await audit(tx, req, "plan." + action, "SubscriptionPlan", key);
      });
      res.json({ success: true, data: null });
    },
  );
}
router.use(
  (
    err: unknown,
    _req: PlatformRequest,
    res: import("express").Response,
    next: import("express").NextFunction,
  ) => {
    if (err instanceof z.ZodError) {
      res
        .status(422)
        .json({
          success: false,
          message: "Validation failed",
          issues: err.issues,
        });
      return;
    }
    if (err instanceof CatalogError) {
      res.status(err.status).json({ success: false, message: err.message });
      return;
    }
    const c = (err as { code?: string })?.code;
    if (c === "P2002" || c === "P2025") {
      res
        .status(c === "P2002" ? 409 : 404)
        .json({
          success: false,
          message: c === "P2002" ? "Duplicate record" : "Record not found",
        });
      return;
    }
    next(err);
  },
);
export default router;
