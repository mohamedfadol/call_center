import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../../../shared/prisma";
import { requirePermission } from "../../rbac/permission.middleware";
import {
  hasPermission,
  type Authorization,
} from "../../rbac/permission.service";
import type { Prisma } from "../../../../generated/prisma/client";

export const contactCrmRouter = Router();
const pageSchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(20),
});
const editSchema = z
  .object({
    displayName: z.string().trim().min(1).max(150),
    email: z.string().trim().email().max(255).nullable(),
    phone: z.string().trim().max(50).nullable(),
    company: z.string().trim().max(150).nullable(),
    bio: z.string().trim().max(5000).nullable(),
  })
  .partial()
  .strict();
contactCrmRouter.get(
  "/capabilities",
  requirePermission("contacts.view"),
  (_req, res) => {
    const a: Authorization = res.locals.authorization;
    res.json({
      success: true,
      data: {
        update: hasPermission(a, "contacts.update"),
        assignmentMonitorView: hasPermission(a,"contacts.assignment.monitor.view"),
        assignmentRetry: hasPermission(a,"contacts.assignment.execution.retry"),
        assignmentCancel: hasPermission(a,"contacts.assignment.execution.cancel"),
        assignmentEngineSettingsView: hasPermission(a,"contacts.assignment.settings.view"),
        assignmentEngineSettingsManage: hasPermission(a,"contacts.assignment.settings.manage"),
        assignmentRulesView: hasPermission(a,"contacts.assignment.rules.view"),
        assignmentRulesCreate: hasPermission(a,"contacts.assignment.rules.create"),
        assignmentRulesUpdate: hasPermission(a,"contacts.assignment.rules.update"),
        assignmentRulesDelete: hasPermission(a,"contacts.assignment.rules.delete"),
        assignmentRulesActivate: hasPermission(a,"contacts.assignment.rules.activate"),
        assignmentRulesSimulate: hasPermission(a,"contacts.assignment.rules.simulate"),
        assignmentRulesHistory: hasPermission(a,"contacts.assignment.rules.history"),
        crmSettingsView: hasPermission(a,"contacts.settings.view"),
        crmSettingsManage: hasPermission(a,"contacts.settings.manage"),
        ownershipView: hasPermission(a,"contacts.ownership.view"),
        ownershipAssign: hasPermission(a,"contacts.ownership.assign"),
        ownershipTransfer: hasPermission(a,"contacts.ownership.transfer"),
        customFieldsView: hasPermission(a,"contacts.customfields.view"),
        customFieldsManage: hasPermission(a,"contacts.customfields.manage"),
        customFieldsWrite: hasPermission(a,"contacts.customfields.write"),
        block: hasPermission(a,"contacts.block.manage"),
        reminders: hasPermission(a,"contacts.reminders.manage"),
        importCreate: hasPermission(a,"contacts.import.create"),
        importView: hasPermission(a,"contacts.import.view"),
        create: hasPermission(a, "contacts.create"),
        labels: hasPermission(a, "labels.view"),
        manageLabels:
          hasPermission(a, "labels.manage") &&
          hasPermission(a, "contacts.update"),
      },
    });
  },
);
contactCrmRouter.patch(
  "/:id",
  requirePermission("contacts.update"),
  async (req, res) => {
    const organizationId = res.locals.authorization.organizationId as string;
    const id = z.string().uuid().parse(req.params.id);
    const data = editSchema.parse(req.body);
    if (!Object.keys(data).length) {
      res.status(422).json({ success: false, message: "No changes supplied" });
      return;
    }
    const duplicate = await prisma.contact.findFirst({
      where: {
        organizationId,
        id: { not: id },
        OR: [
          ...(data.phone ? [{ phone: data.phone }] : []),
          ...(data.email ? [{ email: data.email }] : []),
        ],
      },
      select: { id: true },
    });
    if (duplicate) {
      res
        .status(409)
        .json({ success: false, message: "Phone or email already exists" });
      return;
    }
    const result = await prisma.$transaction(async (tx) => {
      const r = await tx.contact.updateMany({
        where: { id, organizationId },
        data,
      });
      if (r.count)
        await tx.contactCrmActivity.create({
          data: {
            contactId: id,
            actorId: res.locals.authorization.userId,
            kind: "CONTACT_UPDATED",
            detail: Object.keys(data).join(", "),
          },
        });
      return r;
    });
    res
      .status(result.count ? 200 : 404)
      .json({
        success: !!result.count,
        message: result.count ? "Contact updated" : "Contact not found",
      });
  },
);
contactCrmRouter.post(
  "/:id/status",
  async (req, res) => {
    const organizationId = res.locals.authorization.organizationId as string;
    const id = z.string().uuid().parse(req.params.id);
    const { status } = z
      .object({ status: z.enum(["ACTIVE", "ARCHIVED", "BLOCKED"]) })
      .parse(req.body);
    const result = await prisma.$transaction(async (tx) => {
      const canBlock=hasPermission(res.locals.authorization,"contacts.block.manage");
      const canUpdate=hasPermission(res.locals.authorization,"contacts.update");
      if(!canBlock&&!canUpdate)return {count:0};
      if(!canUpdate&&status!=="BLOCKED"&&status!=="ACTIVE")return {count:0};
      if(status==="BLOCKED"&&!canBlock)return {count:0};
      const r = await tx.contact.updateMany({
        where: { id, organizationId, ...(!canBlock?{status:{not:"BLOCKED" as const}}:!canUpdate&&status==="ACTIVE"?{status:"BLOCKED" as const}:{}) },
        data: { status },
      });
      if (r.count)
        await tx.contactCrmActivity.create({
          data: {
            contactId: id,
            actorId: res.locals.authorization.userId,
            kind: "STATUS_CHANGED",
            detail: status,
          },
        });
      return r;
    });
    res
      .status(result.count ? 200 : 404)
      .json({
        success: !!result.count,
        message: result.count ? "Status updated" : "Contact not found",
      });
  },
);
contactCrmRouter.get(
  "/:id/history/:kind",
  requirePermission("contacts.view"),
  async (req, res) => {
    const a: Authorization = res.locals.authorization;
    const organizationId = a.organizationId;
    const id = z.string().uuid().parse(req.params.id);
    const kind = z
      .enum(["conversations", "calls", "statistics", "labels"])
      .parse(req.params.kind);
    const { page, perPage } = pageSchema.parse(req.query);
    const skip = (page - 1) * perPage;
    const contact = await prisma.contact.findFirst({
      where: { id, organizationId },
      select: { id: true, phone: true },
    });
    if (!contact) {
      res.status(404).json({ success: false, message: "Contact not found" });
      return;
    }
    const convAllowed =
      hasPermission(a, "conversations.view.organization") ||
      hasPermission(a, "conversations.view.own");
    const callAllowed =
      hasPermission(a, "calls.view.organization") ||
      hasPermission(a, "calls.view.own");
    const cw: Prisma.ConversationWhereInput = {
      organizationId,
      contactId: id,
      ...(!hasPermission(a, "conversations.view.organization")
        ? { assignedUserId: a.userId }
        : {}),
    };
    const pw: Prisma.PbxCallWhereInput = {
      organizationId,
      OR: contact.phone
        ? [{ caller: contact.phone }, { callee: contact.phone }]
        : [],
      ...(!hasPermission(a, "calls.view.organization")
        ? { initiatedById: a.userId }
        : {}),
    };
    if (kind === "statistics") {
      const [conversations, resolved, calls, answered] = await Promise.all([
        convAllowed ? prisma.conversation.count({ where: cw }) : null,
        convAllowed
          ? prisma.conversation.count({ where: { ...cw, status: "RESOLVED" } })
          : null,
        callAllowed ? prisma.pbxCall.count({ where: pw }) : null,
        callAllowed
          ? prisma.pbxCall.count({
              where: { ...pw, answeredAt: { not: null } },
            })
          : null,
      ]);
      res.json({
        success: true,
        data: { conversations, resolved, calls, answered },
      });
      return;
    }
    if (kind === "conversations" && convAllowed) {
      const [data, total] = await prisma.$transaction([
        prisma.conversation.findMany({
          where: cw,
          skip,
          take: perPage,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: {
            id: true,
            channel: true,
            status: true,
            subject: true,
            createdAt: true,
          },
        }),
        prisma.conversation.count({ where: cw }),
      ]);
      res.json({ success: true, data, pagination: { page, perPage, total } });
      return;
    }
    if (kind === "calls" && callAllowed) {
      const [data, total] = await prisma.$transaction([
        prisma.pbxCall.findMany({
          where: pw,
          skip,
          take: perPage,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: {
            id: true,
            direction: true,
            status: true,
            caller: true,
            callee: true,
            talkSeconds: true,
            createdAt: true,
          },
        }),
        prisma.pbxCall.count({ where: pw }),
      ]);
      res.json({ success: true, data, pagination: { page, perPage, total } });
      return;
    }
    if (kind === "labels" && hasPermission(a, "labels.view")) {
      const where = {
        organizationId,
        contactId: id,
        label: { organizationId },
      };
      const [data, total] = await prisma.$transaction([
        prisma.contactLabel.findMany({
          where,
          skip,
          take: perPage,
          orderBy: { id: "asc" },
          select: { label: { select: { id: true, name: true, color: true } } },
        }),
        prisma.contactLabel.count({ where }),
      ]);
      res.json({ success: true, data, pagination: { page, perPage, total } });
      return;
    }
    res.status(403).json({ success: false, message: "Permission denied" });
  },
);
contactCrmRouter.put(
  "/:id/labels/:labelId",
  requirePermission("contacts.update"),
  requirePermission("labels.manage"),
  async (req, res) => {
    const organizationId = res.locals.authorization.organizationId as string;
    const { id, labelId } = z
      .object({ id: z.string().uuid(), labelId: z.string().uuid() })
      .parse(req.params);
    const { assigned } = z.object({ assigned: z.boolean() }).parse(req.body);
    const ok = await prisma.$transaction(async (tx) => {
      const c = await tx.contact.findFirst({ where: { id, organizationId } });
      const l = await tx.label.findFirst({
        where: { id: labelId, organizationId },
      });
      if (!c || !l) return false;
      if (assigned)
        await tx.contactLabel.upsert({
          where: { contactId_labelId: { contactId: id, labelId } },
          create: { organizationId, contactId: id, labelId },
          update: {},
        });
      else
        await tx.contactLabel.deleteMany({
          where: { organizationId, contactId: id, labelId },
        });
      return true;
    });
    res
      .status(ok ? 200 : 404)
      .json({
        success: ok,
        message: ok ? "Labels updated" : "Contact or label not found",
      });
  },
);
contactCrmRouter.use(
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
