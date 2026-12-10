import { Router } from "express";
import { prisma } from "../../../../shared/prisma";
import { requirePermission } from "../../rbac/permission.middleware";
import { AppError } from "../../../middleware/app-error";
import { crmSettingsInput } from "../services/crm-settings-policy";
export const crmSettingsRouter = Router();
const r = crmSettingsRouter;
r.get(
  "/crm-settings",
  requirePermission("contacts.view"),
  requirePermission("contacts.settings.view"),
  async (_req, res, next) => {
    try {
      const { organizationId } = res.locals.authorization;
      const data = await prisma.crmSettings.findUnique({
        where: { organizationId },
      });
      res.json({ success: true, data });
    } catch (e) {
      next(e);
    }
  },
);
r.put(
  "/crm-settings",
  requirePermission("contacts.view"),
  requirePermission("contacts.settings.view"),
  requirePermission("contacts.settings.manage"),
  async (req, res, next) => {
    try {
      const { organizationId, userId } = res.locals.authorization;
      const { expectedRevision, ...values } = crmSettingsInput.parse(req.body);
      const data = await prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<
          { id: string }[]
        >`SELECT id FROM organization WHERE id=${organizationId} FOR UPDATE`;
        if (!rows.length) throw new AppError("Organization not found", 404);
        const old = await tx.crmSettings.findUnique({
          where: { organizationId },
        });
        if ((old?.revision ?? null) !== expectedRevision)
          throw new AppError("Settings changed; reopen settings", 409);
        const current = await tx.crmSettings.upsert({
          where: { organizationId },
          create: { organizationId, ...values },
          update: { ...values, revision: { increment: 1 } },
        });
        await tx.permissionAuditLog.create({
          data: {
            organizationId,
            actorUserId: userId,
            action: "CRM_SETTINGS_UPDATED",
            targetId: organizationId,
            details: {
              before: old
                ? {
                    requireTeamForOwner: old.requireTeamForOwner,
                    ownershipHistoryPageSize: old.ownershipHistoryPageSize,
                    revision: old.revision,
                  }
                : null,
              after: { ...values, revision: current.revision },
            },
          },
        });
        return current;
      });
      res.json({ success: true, data });
    } catch (e) {
      next(e);
    }
  },
);
