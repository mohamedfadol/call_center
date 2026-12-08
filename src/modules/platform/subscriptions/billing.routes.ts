import { Router, type Response, type NextFunction } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Prisma } from "../../../../generated/prisma/client";
import prisma from "../../../../shared/prisma";
import {
  platformAuth,
  requirePlatformPermission,
  type PlatformRequest,
} from "../auth/platform-auth.middleware";
const router = Router();
router.use(platformAuth, requirePlatformPermission("platform.billing.view"));
const perm = (s: string) => requirePlatformPermission("platform.billing." + s);
const id = z.string().uuid();
const money = z.string().regex(/^\d{1,10}(\.\d{1,2})?$/);
class BillingError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
function fail(status: number, message: string): never {
  throw new BillingError(status, message);
}
const include = {
  subscription: {
    select: {
      organizationId: true,
      planName: true,
      organization: { select: { name: true } },
    },
  },
} as const;
async function audit(
  tx: Prisma.TransactionClient,
  req: PlatformRequest,
  action: string,
  key: string,
  reason: string,
) {
  await tx.platformAuditLog.create({
    data: {
      platformUserId: req.platformUser!.id,
      action: "billing." + action,
      entityType:
        action === "settings" ? "BillingSetting" : "SubscriptionInvoice",
      entityId: key,
      metadata: { reason },
    },
  });
}
router.get("/", async (req, res) => {
  const q = z
    .object({
      search: z.string().max(150).default(""),
      status: z.enum(["DRAFT", "OPEN", "PAID", "VOID"]).optional(),
      page: z.coerce.number().int().min(1).max(100000).default(1),
    })
    .parse(req.query);
  const where: Prisma.SubscriptionInvoiceWhereInput = {
    status: q.status,
    OR: [
      { number: { contains: q.search } },
      { subscription: { organization: { name: { contains: q.search } } } },
    ],
  };
  const [items, total, groups] = await prisma.$transaction([
    prisma.subscriptionInvoice.findMany({
      where,
      include,
      skip: (q.page - 1) * 20,
      take: 20,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    }),
    prisma.subscriptionInvoice.count({ where }),
    prisma.subscriptionInvoice.groupBy({
      by: ["status", "currency"],
      _sum: { total: true },
      _count: { _all: true },
    }),
  ]);
  res.json({ success: true, data: { items, total, groups } });
});
router.get("/settings", perm("settings"), async (_req, res) =>
  res.json({
    success: true,
    data: await prisma.billingSetting.findUnique({ where: { id: "default" } }),
  }),
);
router.put("/settings", perm("settings"), async (req: PlatformRequest, res) => {
  const b = z
    .object({ taxRate: money, reason: z.string().trim().min(3).max(500) })
    .strict()
    .parse(req.body);
  if (new Prisma.Decimal(b.taxRate).gt(100))
    fail(422, "Tax rate must not exceed 100");
  const data = await prisma.$transaction(async (tx) => {
    const s = await tx.billingSetting.upsert({
      where: { id: "default" },
      create: { id: "default", taxRate: b.taxRate },
      update: { taxRate: b.taxRate },
    });
    await audit(tx, req, "settings", "default", b.reason);
    return s;
  });
  res.json({ success: true, data });
});
router.get("/options", perm("create"), async (req, res) => {
  const q = z
    .object({
      search: z.string().max(150).default(""),
      page: z.coerce.number().int().min(1).max(100000).default(1),
    })
    .parse(req.query);
  const where: Prisma.OrganizationSubscriptionWhereInput = {
    status: { in: ["PENDING", "TRIALING", "ACTIVE", "PAST_DUE"] },
    organization: { name: { contains: q.search } },
  };
  const [items, total] = await prisma.$transaction([
    prisma.organizationSubscription.findMany({
      where,
      select: {
        id: true,
        status: true,
        planName: true,
        amount: true,
        currency: true,
        periodStart: true,
        periodEnd: true,
        organization: { select: { name: true } },
      },
      orderBy: { id: "asc" },
      skip: (q.page - 1) * 20,
      take: 20,
    }),
    prisma.organizationSubscription.count({ where }),
  ]);
  res.json({ success: true, data: { items, total } });
});
// UTC calendar arithmetic, clamped to the last day of the target month.
function endDate(start: Date, interval: string) {
  const d = new Date(start);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + (interval === "ANNUAL" ? 12 : 1));
  const last = new Date(d);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  d.setUTCDate(Math.min(day, last.getUTCDate()));
  return d;
}
async function applyInvoice(
  tx: Prisma.TransactionClient,
  key: string,
  actor: string,
) {
  const i = await tx.subscriptionInvoice.findUniqueOrThrow({
    where: { id: key },
  });
  if (i.purpose === "MANUAL" || i.appliedAt || i.status !== "PAID") return;
  await tx.$queryRaw`SELECT id FROM organizationsubscription WHERE id=${i.subscriptionId} FOR UPDATE`;
  const s = await tx.organizationSubscription.findUniqueOrThrow({
    where: { id: i.subscriptionId },
  });
  await tx.$queryRaw`SELECT id FROM organization WHERE id=${s.organizationId} FOR UPDATE`;
  const org = await tx.organization.findUniqueOrThrow({
    where: { id: s.organizationId },
  });
  if (
    org.status !== "ACTIVE" ||
    s.currentOrganizationId !== s.organizationId ||
    s.cancelAtPeriodEnd
  )
    return;
  const now = new Date();
  let start: Date;
  if (i.purpose === "INITIAL") {
    if (!["PENDING", "TRIALING"].includes(s.status)) return;
    start = now;
  } else {
    if (
      !["ACTIVE", "PAST_DUE"].includes(s.status) ||
      !s.periodEnd ||
      s.periodEnd.getTime() !== i.periodStart.getTime()
    )
      return;
    start = s.periodEnd > now ? s.periodEnd : now;
  }
  const end = endDate(start, s.billingInterval);
  await tx.organizationSubscription.update({
    where: { id: s.id },
    data: {
      status: "ACTIVE",
      periodStart: start,
      periodEnd: end,
      trialEndsAt: null,
    },
  });
  await tx.subscriptionInvoice.update({
    where: { id: key },
    data: { appliedAt: now },
  });
  await tx.subscriptionEvent.create({
    data: {
      subscriptionId: s.id,
      action: "subscription.invoice_applied",
      fromStatus: s.status,
      toStatus: "ACTIVE",
      actorPlatformUserId: actor,
      metadata: {
        invoiceId: key,
        purpose: i.purpose,
        periodStart: start.toISOString(),
        periodEnd: end.toISOString(),
      },
    },
  });
}
const paymentReason = z.string().trim().min(3).max(500);
async function balance(tx: Prisma.TransactionClient, key: string) {
  const a = await tx.subscriptionPayment.aggregate({
    where: { invoiceId: key, status: "SUCCEEDED" },
    _sum: { amount: true },
  });
  return a._sum.amount ?? new Prisma.Decimal(0);
}
router.get("/:id/payments", perm("payments.view"), async (req, res) => {
  const key = id.parse(req.params.id);
  const page = z.coerce
    .number()
    .int()
    .min(1)
    .max(100000)
    .default(1)
    .parse(req.query.page);
  const data = await prisma.$transaction(async (tx) => {
    const i = await tx.subscriptionInvoice.findUnique({ where: { id: key } });
    if (!i) fail(404, "Invoice not found");
    const paid = await balance(tx, key);
    const where = { invoiceId: key };
    return {
      paid,
      remaining: i.total.minus(paid),
      items: await tx.subscriptionPayment.findMany({
        where,
        skip: (page - 1) * 20,
        take: 20,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      }),
      total: await tx.subscriptionPayment.count({ where }),
    };
  });
  res.json({ success: true, data });
});
router.post(
  "/:id/payments",
  perm("payments.view"),
  perm("payments.create"),
  async (req: PlatformRequest, res) => {
    const key = id.parse(req.params.id);
    const b = z
      .object({
        amount: money,
        provider: z.enum(["BANK_TRANSFER", "CASH", "MANUAL"]),
        externalReference: z.string().trim().min(3).max(191),
        reason: paymentReason,
      })
      .strict()
      .parse(req.body);
    const amount = new Prisma.Decimal(b.amount);
    if (amount.lte(0)) fail(422, "Amount must be positive");
    const data = await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM subscriptioninvoice WHERE id=${key} FOR UPDATE`;
        const i = await tx.subscriptionInvoice.findUnique({
          where: { id: key },
        });
        if (!i || i.status !== "OPEN") fail(409, "Open invoice required");
        if (amount.gt(i.total.minus(await balance(tx, key))))
          fail(409, "Amount exceeds outstanding balance");
        const p = await tx.subscriptionPayment.create({
          data: {
            invoiceId: key,
            amount,
            currency: i.currency,
            provider: b.provider,
            externalReference: b.externalReference,
          },
        });
        await audit(
          tx,
          req,
          "payment.create",
          key,
          b.reason + " | payment " + p.id,
        );
        return p;
      },
      { isolationLevel: "ReadCommitted" },
    );
    res.status(201).json({ success: true, data });
  },
);
for (const action of ["confirm", "reject"] as const)
  router.post(
    "/:id/payments/:paymentId/" + action,
    perm("payments.view"),
    perm("payments." + action),
    async (req: PlatformRequest, res) => {
      const key = id.parse(req.params.id),
        paymentId = id.parse(req.params.paymentId);
      const b = z.object({ reason: paymentReason }).strict().parse(req.body);
      const data = await prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM subscriptioninvoice WHERE id=${key} FOR UPDATE`;
          const i = await tx.subscriptionInvoice.findUnique({
            where: { id: key },
          });
          const p = await tx.subscriptionPayment.findFirst({
            where: { id: paymentId, invoiceId: key },
          });
          if (!i || !p) fail(404, "Payment not found");
          if (p.status !== "PENDING") fail(409, "Payment already processed");
          if (action === "confirm") {
            if (
              i.status !== "OPEN" ||
              p.currency !== i.currency ||
              p.amount.lte(0)
            )
              fail(409, "Payment cannot be confirmed");
            const paid = (await balance(tx, key)).plus(p.amount);
            if (paid.gt(i.total))
              fail(409, "Payment exceeds outstanding balance");
            if (paid.eq(i.total))
              await tx.subscriptionInvoice.update({
                where: { id: key },
                data: { status: "PAID", paidAt: new Date() },
              });
          }
          const result = await tx.subscriptionPayment.update({
            where: { id: paymentId },
            data: {
              status: action === "confirm" ? "SUCCEEDED" : "FAILED",
              paidAt: action === "confirm" ? new Date() : null,
            },
          });
          if (action === "confirm")
            await applyInvoice(tx, key, req.platformUser!.id);
          await audit(
            tx,
            req,
            "payment." + action,
            key,
            b.reason + " | payment " + paymentId,
          );
          return result;
        },
        { isolationLevel: "ReadCommitted" },
      );
      res.json({ success: true, data });
    },
  );
router.get("/:id", async (req, res) => {
  const data = await prisma.subscriptionInvoice.findUnique({
    where: { id: id.parse(req.params.id) },
    include: {
      ...include,
      items: true,
      payments: { take: 100, orderBy: { createdAt: "desc" } },
    },
  });
  if (!data) fail(404, "Invoice not found");
  res.json({ success: true, data });
});
router.post("/", perm("create"), async (req: PlatformRequest, res) => {
  const b = z
    .object({
      subscriptionId: id,
      purpose: z.enum(["MANUAL", "INITIAL", "RENEWAL"]).default("MANUAL"),
      discountAmount: money.default("0"),
      reason: z.string().trim().min(3).max(500),
    })
    .strict()
    .parse(req.body);
  const data = await prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM organizationsubscription WHERE id=${b.subscriptionId} FOR UPDATE`;
      const s = await tx.organizationSubscription.findUnique({
        where: { id: b.subscriptionId },
      });
      if (!s) fail(404, "Subscription not found");
      const org = await tx.organization.findUniqueOrThrow({
        where: { id: s.organizationId },
      });
      if (
        org.status !== "ACTIVE" ||
        s.currentOrganizationId !== s.organizationId ||
        s.cancelAtPeriodEnd
      )
        fail(409, "Subscription is not eligible");
      let start: Date, end: Date;
      if (b.purpose === "INITIAL") {
        if (!["PENDING", "TRIALING"].includes(s.status))
          fail(409, "Initial invoice requires pending or trial subscription");
        start = new Date();
        end = endDate(start, s.billingInterval);
      } else {
        if (
          !s.periodStart ||
          !s.periodEnd ||
          !["ACTIVE", "PAST_DUE"].includes(s.status)
        )
          fail(409, "Subscription has no eligible billing period");
        start = b.purpose === "RENEWAL" ? s.periodEnd : s.periodStart;
        end =
          b.purpose === "RENEWAL"
            ? endDate(start, s.billingInterval)
            : s.periodEnd;
      }
      const cycleKey =
        s.id +
        ":" +
        (b.purpose === "INITIAL" ? "INITIAL" : start.toISOString());
      const existing = await tx.subscriptionInvoice.findFirst({
        where: {
          subscriptionId: s.id,
          status: { not: "VOID" },
          OR: [
            { cycleKey },
            ...(b.purpose === "INITIAL"
              ? [{ purpose: "INITIAL" as const }]
              : [{ periodStart: { lt: end }, periodEnd: { gt: start } }]),
          ],
        },
      });
      if (existing) fail(409, "Invoice already exists for billing cycle");
      const setting = await tx.billingSetting.findUnique({
        where: { id: "default" },
      });
      if (!setting) fail(409, "Configure tax first");
      const discount = new Prisma.Decimal(b.discountAmount);
      if (discount.gt(s.amount)) fail(422, "Discount exceeds subtotal");
      const tax = s.amount
        .minus(discount)
        .times(setting.taxRate)
        .div(100)
        .toDecimalPlaces(2);
      const total = s.amount.minus(discount).plus(tax);
      if (total.lte(0)) fail(422, "Zero total invoices are not supported");
      if (total.gt("9999999999.99"))
        fail(422, "Invoice total exceeds supported range");
      const item = await tx.subscriptionInvoice.create({
        data: {
          subscriptionId: s.id,
          number: "DRAFT-" + randomUUID(),
          cycleKey,
          purpose: b.purpose,
          currency: s.currency,
          subtotal: s.amount,
          discountAmount: discount,
          taxRate: setting.taxRate,
          taxAmount: tax,
          total,
          periodStart: start,
          periodEnd: end,
          items: {
            create: {
              description: s.planName + " subscription",
              amount: s.amount,
            },
          },
        },
      });
      await audit(tx, req, "create", item.id, b.reason);
      return item;
    },
    { isolationLevel: "ReadCommitted" },
  );
  res.status(201).json({ success: true, data });
});
for (const action of ["issue", "void"] as const)
  router.post(
    "/:id/" + action,
    perm(action),
    async (req: PlatformRequest, res) => {
      const key = id.parse(req.params.id);
      const b = z
        .object({ reason: z.string().trim().min(3).max(500) })
        .strict()
        .parse(req.body);
      const data = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM subscriptioninvoice WHERE id=${key} FOR UPDATE`;
        const i = await tx.subscriptionInvoice.findUnique({
          where: { id: key },
        });
        if (!i) fail(404, "Invoice not found");
        if (i.status !== "DRAFT")
          fail(409, "Only draft invoices may be changed");
        if (await tx.subscriptionPayment.count({ where: { invoiceId: key } }))
          fail(409, "Invoice has payment records");
        const data = await tx.subscriptionInvoice.update({
          where: { id: key },
          data:
            action === "issue"
              ? {
                  status: "OPEN",
                  number: "INV-" + randomUUID(),
                  dueAt: new Date(Date.now() + 7 * 86400000),
                }
              : { status: "VOID", cycleKey: null },
        });
        await audit(tx, req, action, key, b.reason);
        return data;
      });
      res.json({ success: true, data });
    },
  );
router.use(
  (err: unknown, _req: PlatformRequest, res: Response, next: NextFunction) => {
    if (err instanceof BillingError) {
      res.status(err.status).json({ success: false, message: err.message });
      return;
    }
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
    if ((err as { code?: string })?.code === "P2002") {
      res
        .status(409)
        .json({
          success: false,
          message: "Duplicate invoice cycle or payment reference",
        });
      return;
    }
    next(err);
  },
);
export default router;
