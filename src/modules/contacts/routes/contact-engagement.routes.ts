import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../../../shared/prisma";
import { requirePermission } from "../../rbac/permission.middleware";
export const contactEngagementRouter = Router();
const uuid = z.string().uuid();
const consent = z
  .object({
    status: z.enum(["UNKNOWN", "OPTED_IN", "OPTED_OUT"]),
    reason: z.string().trim().min(1).max(500),
  })
  .strict();
contactEngagementRouter.get(
  "/:id/engagement",
  requirePermission("contacts.view"),
  async (req, res) => {
    const { organizationId } = res.locals.authorization;
    const id = uuid.parse(req.params.id);
    const data = await prisma.contact.findFirst({
      where: { id, organizationId },
      select: { marketingConsent: true, marketingConsentAt: true },
    });
    res.status(data ? 200 : 404).json({ success: !!data, data });
  },
);
contactEngagementRouter.put(
  "/:id/engagement",
  requirePermission("contacts.view"),
  requirePermission("contacts.update"),
  async (req, res) => {
    const { organizationId, userId } = res.locals.authorization;
    const id = uuid.parse(req.params.id);
    const input = consent.parse(req.body);
    const ok = await prisma.$transaction(async (tx) => {
      const result = await tx.contact.updateMany({
        where: { id, organizationId },
        data: {
          marketingConsent: input.status,
          marketingConsentAt: new Date(),
        },
      });
      if (!result.count) return false;
      await tx.contactCrmActivity.create({
        data: {
          contactId: id,
          actorId: userId,
          kind: "MARKETING_CONSENT",
          detail: `${input.status}: ${input.reason}`,
        },
      });
      return true;
    });
    res.status(ok ? 200 : 404).json({ success: ok });
  },
);
contactEngagementRouter.get(
  "/:id/activities",
  requirePermission("contacts.view"),
  async (req, res) => {
    const { organizationId } = res.locals.authorization;
    const contactId = uuid.parse(req.params.id);
    const { page, perPage } = z
      .object({
        page: z.coerce.number().int().min(1).max(100000).default(1),
        perPage: z.coerce.number().int().min(1).max(100).default(10),
      })
      .parse(req.query);
    const where = { contactId, contact: { organizationId } };
    const [data, total] = await prisma.$transaction([
      prisma.contactCrmActivity.findMany({
        where,
        skip: (page - 1) * perPage,
        take: perPage,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      }),
      prisma.contactCrmActivity.count({ where }),
    ]);
    res.json({ success: true, data, pagination: { page, perPage, total } });
  },
);
contactEngagementRouter.use(
  (
    err: unknown,
    _req: import("express").Request,
    res: import("express").Response,
    next: import("express").NextFunction,
  ) => {
    if (err instanceof z.ZodError) {
      res
        .status(422)
        .json({
          success: false,
          message: "Validation failed",
          errors: err.flatten(),
        });
      return;
    }
    next(err);
  },
);
