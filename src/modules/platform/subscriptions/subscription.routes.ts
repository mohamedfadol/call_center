import { Router, type Response, type NextFunction } from "express";
import { z } from "zod";
import type { Prisma } from "../../../../generated/prisma/client";
import prisma from "../../../../shared/prisma";
import {
  platformAuth,
  requirePlatformPermission,
  type PlatformRequest,
} from "../auth/platform-auth.middleware";
const router = Router();
router.use(
  platformAuth,
  requirePlatformPermission("platform.subscriptions.view"),
);
const perm = (a: string) =>
  requirePlatformPermission("platform.subscriptions." + a);
const id = z.string().uuid();
const statuses = z.enum([
  "PENDING",
  "TRIALING",
  "ACTIVE",
  "PAST_DUE",
  "SUSPENDED",
  "EXPIRED",
  "CANCELED",
]);
class SubError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
function fail(status: number, message: string): never {
  throw new SubError(status, message);
}
const include = {
  organization: { select: { id: true, name: true, slug: true, status: true } },
} as const;
function endDate(start: Date, interval: "MONTHLY" | "ANNUAL") {
  const d = new Date(start);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + (interval === "MONTHLY" ? 1 : 12));
  const last = new Date(d);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  d.setUTCDate(Math.min(day, last.getUTCDate()));
  return d;
}
async function audit(
  tx: Prisma.TransactionClient,
  req: PlatformRequest,
  subId: string,
  action: string,
  from: z.infer<typeof statuses> | null,
  to: z.infer<typeof statuses>,
  reason: string,
) {
  const metadata = { reason, from, to };
  await tx.subscriptionEvent.create({
    data: {
      subscriptionId: subId,
      action: "subscription." + action,
      fromStatus: from,
      toStatus: to,
      actorPlatformUserId: req.platformUser!.id,
      metadata,
    },
  });
  await tx.platformAuditLog.create({
    data: {
      platformUserId: req.platformUser!.id,
      action: "subscription." + action,
      entityType: "OrganizationSubscription",
      entityId: subId,
      metadata,
    },
  });
}
router.get("/", async (req, res) => {
  const q = z
    .object({
      search: z.string().max(150).default(""),
      status: statuses.optional(),
      page: z.coerce.number().int().min(1).max(100000).default(1),
      perPage: z.coerce.number().int().min(1).max(100).default(20),
    })
    .parse(req.query);
  const where: Prisma.OrganizationSubscriptionWhereInput = {
    status: q.status,
    OR: [
      { organization: { name: { contains: q.search } } },
      { organization: { slug: { contains: q.search } } },
      { planName: { contains: q.search } },
    ],
  };
  const [items, total, groups] = await prisma.$transaction([
    prisma.organizationSubscription.findMany({
      where,
      include,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (q.page - 1) * q.perPage,
      take: q.perPage,
    }),
    prisma.organizationSubscription.count({ where }),
    prisma.organizationSubscription.groupBy({
      by: ["status"],
      _count: { _all: true },
    }),
  ]);
  res.json({ success: true, data: { items, total, groups } });
});
router.get("/options", perm("create"), async (req, res) => {
  const q = z
    .object({
      search: z.string().max(150).default(""),
      page: z.coerce.number().int().min(1).max(100000).default(1),
    })
    .parse(req.query);
  const where: Prisma.OrganizationWhereInput = {
    status: { in: ["ACTIVE", "PENDING"] },
    name: { contains: q.search },
    subscriptions: { none: { currentOrganizationId: { not: null } } },
  };
  const [organizations, total, prices] = await prisma.$transaction([
    prisma.organization.findMany({
      where,
      select: { id: true, name: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      skip: (q.page - 1) * 50,
      take: 50,
    }),
    prisma.organization.count({ where }),
    prisma.subscriptionPlanPrice.findMany({
      where: { status: "ACTIVE", plan: { status: "ACTIVE" } },
      include: { plan: { select: { name: true } } },
      orderBy: { id: "asc" },
    }),
  ]);
  res.json({ success: true, data: { organizations, total, prices } });
});
router.get("/:id", async (req, res) => {
  const item = await prisma.organizationSubscription.findUnique({
    where: { id: id.parse(req.params.id) },
    include: {
      ...include,
      entitlements: true,
      events: { orderBy: { createdAt: "desc" }, take: 100 },
    },
  });
  if (!item) fail(404, "Subscription not found");
  const organizationId = item.organizationId;
  const [users, channels, teams, sip_extensions] = await Promise.all([
    prisma.user.count({ where: { organizationId } }),
    prisma.channelAccount.count({ where: { organizationId } }),
    prisma.team.count({ where: { organizationId } }),
    prisma.sipAgentExtension.count({ where: { organizationId } }),
  ]);
  res.json({
    success: true,
    data: { ...item, usage: { users, channels, teams, sip_extensions } },
  });
});
router.post("/", perm("create"), async (req: PlatformRequest, res) => {
  const b = z
    .object({
      organizationId: id,
      priceId: id,
      reason: z.string().trim().min(3).max(500),
    })
    .strict()
    .parse(req.body);
  const item = await prisma.$transaction(
    async (tx) => {
      const org = await tx.organization.findUnique({
        where: { id: b.organizationId },
      });
      if (!org || !["ACTIVE", "PENDING"].includes(org.status))
        fail(409, "Organization unavailable");
      const initial = await tx.subscriptionPlanPrice.findUnique({
        where: { id: b.priceId },
      });
      if (!initial) fail(404, "Price not found");
      await tx.$queryRaw`SELECT id FROM subscriptionplan WHERE id = ${initial.planId} FOR UPDATE`;
      const p = await tx.subscriptionPlanPrice.findUnique({
        where: { id: b.priceId },
        include: {
          plan: { include: { features: { include: { feature: true } } } },
        },
      });
      if (
        !p ||
        p.status !== "ACTIVE" ||
        p.plan.status !== "ACTIVE" ||
        Number(p.amount) <= 0
      )
        fail(409, "Published price required");
      const features = p.plan.features.filter(
        (f) => f.feature.status === "ACTIVE",
      );
      if (!features.some((f) => f.enabled)) fail(409, "No enabled features");
      const s = await tx.organizationSubscription.create({
        data: {
          organizationId: org.id,
          currentOrganizationId: org.id,
          planId: p.planId,
          priceId: p.id,
          planCode: p.plan.code,
          planName: p.plan.name,
          amount: p.amount,
          currency: p.currency,
          billingInterval: p.billingInterval,
          entitlements: {
            create: features.map((f) => ({
              featureCode: f.feature.code,
              featureName: f.feature.name,
              valueType: f.feature.valueType,
              enabled: f.enabled,
              limitValue: f.limitValue,
            })),
          },
        },
      });
      await audit(tx, req, s.id, "create", null, "PENDING", b.reason);
      return s;
    },
    { isolationLevel: "ReadCommitted" },
  );
  res.status(201).json({ success: true, data: item });
});
const actions = [
  "activate",
  "trial",
  "renew",
  "suspend",
  "resume",
  "cancel",
  "expire",
] as const;
for (const action of actions)
  router.post(
    "/:id/" + action,
    perm(action),
    async (req: PlatformRequest, res) => {
      const key = id.parse(req.params.id);
      const b = z
        .object({
          reason: z.string().trim().min(3).max(500),
          trialDays: z.number().int().min(1).max(90).optional(),
          atPeriodEnd: z.boolean().optional(),
          expectedUpdatedAt: z.string().datetime(),
        })
        .strict()
        .parse(req.body);
      const item = await prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM organizationsubscription WHERE id = ${key} FOR UPDATE`;
          const s = await tx.organizationSubscription.findUnique({
            where: { id: key },
            include: { organization: true },
          });
          if (!s) fail(404, "Subscription not found");
          if (s.updatedAt.toISOString() !== b.expectedUpdatedAt)
            fail(409, "Subscription changed; refresh before retrying");
          const now = new Date();
          const future = !!s.periodEnd && s.periodEnd > now;
          let data: Prisma.OrganizationSubscriptionUncheckedUpdateInput = {};
          let target: z.infer<typeof statuses> = s.status;
          const allowed = (...states: string[]) => {
            if (!states.includes(s.status))
              fail(409, "Invalid subscription state");
          };
          switch (action) {
            case "trial":
              allowed("PENDING");
              if (s.organization.status !== "ACTIVE")
                fail(409, "Organization must be active");
              target = "TRIALING";
              data = {
                periodStart: now,
                periodEnd: new Date(
                  now.getTime() + (b.trialDays ?? 14) * 86400000,
                ),
                trialEndsAt: new Date(
                  now.getTime() + (b.trialDays ?? 14) * 86400000,
                ),
              };
              break;
            case "activate":
              allowed("PENDING", "TRIALING");
              if (s.organization.status !== "ACTIVE")
                fail(409, "Organization must be active");
              target = "ACTIVE";
              data = {
                periodStart: now,
                periodEnd: endDate(now, s.billingInterval),
                trialEndsAt: null,
              };
              break;
            case "renew":
              allowed("ACTIVE", "PAST_DUE");
              if (s.organization.status !== "ACTIVE" || s.cancelAtPeriodEnd)
                fail(409, "Renewal unavailable");
              {
                const start = future ? s.periodEnd! : now;
                target = "ACTIVE";
                data = {
                  periodStart: future ? s.periodStart : now,
                  periodEnd: endDate(start, s.billingInterval),
                };
              }
              break;
            case "suspend":
              allowed("ACTIVE", "TRIALING");
              target = "SUSPENDED";
              break;
            case "resume":
              allowed("SUSPENDED");
              if (!future || s.organization.status !== "ACTIVE")
                fail(409, "Active organization and valid period required");
              target = s.trialEndsAt ? "TRIALING" : "ACTIVE";
              break;
            case "cancel":
              allowed("PENDING", "ACTIVE", "TRIALING", "PAST_DUE", "SUSPENDED");
              if (b.atPeriodEnd) {
                if (!future) fail(409, "No future period end");
                data = { cancelAtPeriodEnd: true };
              } else {
                target = "CANCELED";
                data = {
                  canceledAt: now,
                  cancelAtPeriodEnd: false,
                  currentOrganizationId: null,
                };
              }
              break;
            case "expire":
              allowed("ACTIVE", "TRIALING", "PAST_DUE", "SUSPENDED");
              if (!s.periodEnd || future) fail(409, "Period has not ended");
              target = s.cancelAtPeriodEnd ? "CANCELED" : "EXPIRED";
              data = {
                currentOrganizationId: null,
                cancelAtPeriodEnd: false,
                ...(target === "CANCELED" ? { canceledAt: now } : {}),
              };
              break;
          }
          const updated = await tx.organizationSubscription.update({
            where: { id: key },
            data: { ...data, status: target },
          });
          await audit(tx, req, key, action, s.status, target, b.reason);
          return updated;
        },
        { isolationLevel: "ReadCommitted" },
      );
      res.json({ success: true, data: item });
    },
  );
router.use(
  (err: unknown, _req: PlatformRequest, res: Response, next: NextFunction) => {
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
    if (err instanceof SubError) {
      res.status(err.status).json({ success: false, message: err.message });
      return;
    }
    if ((err as { code?: string })?.code === "P2002") {
      res
        .status(409)
        .json({
          success: false,
          message: "Organization already has a current subscription",
        });
      return;
    }
    next(err);
  },
);
export default router;
