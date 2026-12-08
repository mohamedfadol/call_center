import { Router } from "express";
import prisma from "../../../../shared/prisma";
import { platformRateLimit } from "../middleware/platform-rate-limit.middleware";
import { landingSchema, defaultLanding } from "./landing.content";
const router = Router();
router.use((req, res, next) => {
  const host = (
    process.env.PUBLIC_SITE_HOST || "call.stride-task.com"
  ).toLowerCase();
  if (req.hostname.toLowerCase() !== host) return next("router");
  res.setHeader("Cache-Control", "no-store");
  next();
});
router.get("/", (_req, res) =>
  res.render("platform/site", { title: "Bevatel", customerSite: true }),
);

router.get("/pricing", (_req, res) => res.redirect("/#pricing"));

router.get(["/login", "/admin/login"], async (req, res) => {
  const setting = await prisma.landingPageSetting.findUnique({
    where: { id: "default" },
  });
  const base = landingSchema.parse(setting?.published ?? defaultLanding);
  const ar = req.query.lang === "ar" && !!base.ar;
  res.render("platform/customer-login", {
    base,
    content: ar ? base.ar : base,
    ar,
    settings: base.login || {},
  });
});
router.get(
  "/api/v1/public/landing",
  platformRateLimit("landing-public", 60, 60),
  async (_req, res) => {
    const [setting, plans] = await prisma.$transaction([
      prisma.landingPageSetting.findUnique({ where: { id: "default" } }),
      prisma.subscriptionPlan.findMany({
        where: {
          status: "ACTIVE",
          prices: { some: { status: "ACTIVE" } },
        },
        orderBy: [
          {
            sortOrder: "asc",
          },
          { id: "asc" },
        ],
        select: {
          id: true,
          name: true,
          description: true,
          prices: {
            where: {
              status: "ACTIVE",
            },
            orderBy: {
              version: "desc",
            },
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

export default router;
