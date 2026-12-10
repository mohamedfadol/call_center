import { permitsOwnership } from "../services/crm-settings-policy";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../../../shared/prisma";
import { requirePermission } from "../../rbac/permission.middleware";
import { hasPermission } from "../../rbac/permission.service";
import { AppError } from "../../../middleware/app-error";
export const contactOwnershipRouter = Router();
const r = contactOwnershipRouter;
const uuid = z.string().uuid();
const inputSchema = z
  .object({
    ownerId: uuid.nullable(),
    teamId: uuid.nullable(),
    expectedUpdatedAt: z.string().datetime().nullable(),
  })
  .strict();
r.get(
  "/:id/ownership",
  requirePermission("contacts.view"),
  requirePermission("contacts.ownership.view"),
  async (req, res) => {
    const { organizationId } = res.locals.authorization;
    const id = uuid.parse(req.params.id);
    if (
      !(await prisma.contact.findFirst({
        where: { id, organizationId },
        select: { id: true },
      }))
    )
      throw new AppError("Contact not found", 404);
    const [current, users, teams] = await Promise.all([
      prisma.contactOwnership.findFirst({
        where: { contactId: id, organizationId },
      }),
      prisma.user.findMany({
        where: { organizationId, status: "ACTIVE" },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
        take: 500,
      }),
      prisma.team.findMany({
        where: { organizationId, isActive: true },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
        take: 500,
      }),
    ]);
    res.json({ success: true, data: { current, users, teams } });
  },
);
r.put(
  "/:id/ownership",
  requirePermission("contacts.view"),
  requirePermission("contacts.ownership.view"),
  requirePermission("contacts.ownership.assign"),
  async (req, res) => {
    const a = res.locals.authorization;
    const { organizationId, userId } = a;
    const id = uuid.parse(req.params.id);
    const { ownerId, teamId, expectedUpdatedAt } = inputSchema.parse(req.body);
    const data = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM organization WHERE id=${organizationId} FOR UPDATE`;
      const settings = await tx.crmSettings.findUnique({
        where: { organizationId },
      });
      if (!permitsOwnership(settings, ownerId, teamId))
        throw new AppError("Select a team before assigning an owner", 422);
      const rows = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM contact WHERE id=${id} AND organizationId=${organizationId} FOR UPDATE`;
      if (!rows.length) throw new AppError("Contact not found", 404);
      const old = await tx.contactOwnership.findFirst({
        where: { contactId: id, organizationId },
      });
      if ((old?.updatedAt.toISOString() ?? null) !== expectedUpdatedAt)
        throw new AppError("Assignment changed; reload contact", 409);
      if (
        (old?.ownerId ?? null) === ownerId &&
        (old?.teamId ?? null) === teamId
      )
        throw new AppError("No assignment change", 400);
      if (
        (old?.ownerId || old?.teamId) &&
        !hasPermission(a, "contacts.ownership.transfer")
      )
        throw new AppError("Transfer permission required", 403);
      if (
        ownerId &&
        !(await tx.user.findFirst({
          where: { id: ownerId, organizationId, status: "ACTIVE" },
        }))
      )
        throw new AppError("Invalid owner", 422);
      if (
        teamId &&
        !(await tx.team.findFirst({
          where: { id: teamId, organizationId, isActive: true },
        }))
      )
        throw new AppError("Invalid team", 422);
      if (
        ownerId &&
        teamId &&
        !(await tx.teamMember.findFirst({ where: { userId: ownerId, teamId } }))
      )
        throw new AppError("Owner must belong to selected team", 422);
      const current = await tx.contactOwnership.upsert({
        where: { contactId: id },
        create: { contactId: id, organizationId, ownerId, teamId },
        update: { ownerId, teamId },
      });
      await tx.contactCrmActivity.create({
        data: {
          contactId: id,
          actorId: userId,
          kind: "OWNERSHIP_CHANGED",
          detail: JSON.stringify({
            from: {
              ownerId: old?.ownerId ?? null,
              teamId: old?.teamId ?? null,
            },
            to: { ownerId, teamId },
          }),
        },
      });
      if (ownerId && ownerId !== old?.ownerId)
        await tx.notification.create({
          data: {
            organizationId,
            userId: ownerId,
            type: "SYSTEM",
            title: "Contact assigned",
            body: `Contact ${id} has been assigned to you.`,
          },
        });
      return current;
    });
    res.json({ success: true, data });
  },
);
r.get(
  "/:id/ownership/history",
  requirePermission("contacts.view"),
  requirePermission("contacts.ownership.history"),
  async (req, res) => {
    const { organizationId } = res.locals.authorization;
    const id = uuid.parse(req.params.id);
    const page = z.coerce
      .number()
      .int()
      .min(1)
      .max(10000)
      .default(1)
      .parse(req.query.page);
    const settings = await prisma.crmSettings.findUnique({
      where: { organizationId },
    });
    const perPage = z.coerce
      .number()
      .int()
      .min(1)
      .max(100)
      .default(settings?.ownershipHistoryPageSize ?? 20)
      .parse(req.query.perPage);
    if (!(await prisma.contact.findFirst({ where: { id, organizationId } })))
      throw new AppError("Contact not found", 404);
    const where = {
      contactId: id,
      kind: "OWNERSHIP_CHANGED",
      contact: { organizationId },
    };
    const [data, total] = await prisma.$transaction([
      prisma.contactCrmActivity.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * perPage,
        take: perPage,
      }),
      prisma.contactCrmActivity.count({ where }),
    ]);
    res.json({ success: true, data, pagination: { page, perPage, total } });
  },
);
