import { Router } from "express";
import prisma from "../../../../shared/prisma";
import { Prisma } from "../../../../generated/prisma/client";
import {
  platformAuth,
  requirePlatformPermission,
  type PlatformRequest,
} from "../auth/platform-auth.middleware";
import { platformRateLimit } from "../middleware/platform-rate-limit.middleware";
import { landingSchema, defaultLanding } from "./landing.content";
const router = Router();
router.get(
  "/public",
  platformRateLimit("landing-public", 60, 60),
  async (_req, res) => {
    const [setting, plans] = await prisma.$transaction([
      prisma.landingPageSetting.findUnique({ where: { id: "default" } }),
      prisma.subscriptionPlan.findMany({
        where: { status: "ACTIVE", prices: { some: { status: "ACTIVE" } } },
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        select: {
          id: true,
          name: true,
          description: true,
          prices: {
            where: { status: "ACTIVE" },
            orderBy: { version: "desc" },
            select: {
              id: true,
              billingInterval: true,
              currency: true,
              amount: true,
            },
          },
          features: {
            where: { feature: { status: "ACTIVE" } },
            select: {
              enabled: true,
              limitValue: true,
              feature: { select: { name: true, valueType: true } },
            },
          },
        },
      }),
    ]);
    res.json({
      success: true,
      data: {
        content: landingSchema.parse(setting?.published ?? defaultLanding),
        plans: plans.map((p) => ({
          ...p,
          prices: p.prices.filter(
            (price, i, all) =>
              all.findIndex(
                (x) =>
                  x.billingInterval === price.billingInterval &&
                  x.currency === price.currency,
              ) === i,
          ),
        })),
      },
    });
  },
);
router.use(platformAuth, requirePlatformPermission("platform.landing.view"));
router.get("/", async (_req, res) =>
  res.json({
    success: true,
    data: (await prisma.landingPageSetting.findUnique({
      where: { id: "default" },
    })) ?? { draft: defaultLanding, published: null, publishedAt: null },
  }),
);
router.put(
  "/",
  requirePlatformPermission("platform.landing.manage"),
  async (req: PlatformRequest, res) => {
    const draft = landingSchema.parse(req.body) as Prisma.InputJsonValue;
    const data = await prisma.$transaction(async (tx) => {
      const row = await tx.landingPageSetting.upsert({
        where: { id: "default" },
        create: { id: "default", draft },
        update: { draft },
      });
      await tx.platformAuditLog.create({
        data: {
          platformUserId: req.platformUser!.id,
          action: "landing.save",
          entityType: "LandingPageSetting",
          metadata: { id: "default" },
        },
      });
      return row;
    });
    res.json({ success: true, data });
  },
);
router.post(
  "/publish",
  requirePlatformPermission("platform.landing.manage"),
  async (req: PlatformRequest, res) => {
    const data = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM landingpagesetting WHERE id = 'default' FOR UPDATE`;
      const row = await tx.landingPageSetting.findUniqueOrThrow({
        where: { id: "default" },
      });
      const published = landingSchema.parse(row.draft) as Prisma.InputJsonValue;
      const updated = await tx.landingPageSetting.update({
        where: { id: "default" },
        data: { published, publishedAt: new Date() },
      });
      await tx.platformAuditLog.create({
        data: {
          platformUserId: req.platformUser!.id,
          action: "landing.publish",
          entityType: "LandingPageSetting",
          metadata: { id: "default" },
        },
      });
      return updated;
    });
    res.json({ success: true, data });
  },
);
export default router;
