import multer from "multer";
import { readContactWorkbook } from "../services/contact-xlsx";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../../../shared/prisma";
import { requirePermission } from "../../rbac/permission.middleware";
import { AppError } from "../../../middleware/app-error";
export const contactAutomationRouter = Router();
const pageSchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(20),
});
const summary = {
  id: true,
  status: true,
  total: true,
  processed: true,
  created: true,
  createdAt: true,
} as const;
contactAutomationRouter.post(
  "/imports/preview-xlsx",
  requirePermission("contacts.import.create"),
  multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 1024 * 1024, files: 1 },
  }).single("file"),
  async (req, res) => {
    if (!req.file || !/\.xlsx$/i.test(req.file.originalname))
      throw new AppError("XLSX file required", 422);
    res.json({
      success: true,
      data: await readContactWorkbook(req.file.buffer),
    });
  },
);
contactAutomationRouter.post(
  "/imports",
  requirePermission("contacts.import.create"),
  async (req, res) => {
    const { organizationId, userId } = res.locals.authorization;
    const { rows } = z
      .object({
        rows: z
          .array(
            z.object({
              displayName: z.string().max(500).nullable(),
              phone: z.string().max(500).nullable(),
              email: z.string().max(500).nullable(),
              company: z.string().max(500).nullable(),
            }),
          )
          .min(1)
          .max(2000),
      })
      .parse(req.body);
    const data = await prisma.contactImportJob.create({
      data: { organizationId, userId, total: rows.length, rows, errors: [] },
      select: summary,
    });
    res.status(202).json({ success: true, data });
  },
);
contactAutomationRouter.get(
  "/imports",
  requirePermission("contacts.import.view"),
  async (req, res) => {
    const { organizationId } = res.locals.authorization;
    const { page, perPage } = pageSchema.parse(req.query);
    const where = { organizationId };
    const [data, total] = await prisma.$transaction([
      prisma.contactImportJob.findMany({
        where,
        select: summary,
        skip: (page - 1) * perPage,
        take: perPage,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      }),
      prisma.contactImportJob.count({ where }),
    ]);
    res.json({ success: true, data, pagination: { page, perPage, total } });
  },
);
contactAutomationRouter.get(
  "/imports/:id/errors",
  requirePermission("contacts.import.view"),
  async (req, res) => {
    const job = await prisma.contactImportJob.findFirst({
      where: {
        id: z.string().uuid().parse(req.params.id),
        organizationId: res.locals.authorization.organizationId,
      },
    });
    if (!job) throw new AppError("Not found", 404);
    const csv = (job.errors as { row: number; message: string }[])
      .map((x) => `${x.row},"${x.message.replace(/"/g, '""')}"`)
      .join("\r\n");
    res
      .attachment("import-errors.csv")
      .type("text/csv")
      .send("row,message\r\n" + csv);
  },
);
contactAutomationRouter.get(
  "/:id/reminders",
  requirePermission("contacts.reminders.manage"),
  async (req, res) => {
    const { organizationId } = res.locals.authorization;
    const contactId = z.string().uuid().parse(req.params.id);
    const { page, perPage } = pageSchema.parse(req.query);
    const where = { organizationId, contactId, contact: { organizationId } };
    const [data, total] = await prisma.$transaction([
      prisma.contactFollowUp.findMany({
        where,
        skip: (page - 1) * perPage,
        take: perPage,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      }),
      prisma.contactFollowUp.count({ where }),
    ]);
    res.json({ success: true, data, pagination: { page, perPage, total } });
  },
);
contactAutomationRouter.post(
  "/:id/reminders",
  requirePermission("contacts.reminders.manage"),
  async (req, res) => {
    const { organizationId, userId } = res.locals.authorization;
    const contactId = z.string().uuid().parse(req.params.id);
    const { note, dueAt } = z
      .object({
        note: z.string().trim().min(1).max(1000),
        dueAt: z.iso.datetime(),
      })
      .parse(req.body);
    if (new Date(dueAt) <= new Date())
      throw new AppError("Choose a future date", 422);
    const data = await prisma.$transaction(async (tx) => {
      if (
        !(await tx.contact.findFirst({
          where: { id: contactId, organizationId },
        }))
      )
        throw new AppError("Not found", 404);
      const r = await tx.contactFollowUp.create({
        data: {
          organizationId,
          userId,
          contactId,
          note,
          dueAt: new Date(dueAt),
        },
      });
      await tx.contactCrmActivity.create({
        data: {
          contactId,
          actorId: userId,
          kind: "FOLLOW_UP_CREATED",
          detail: r.id,
        },
      });
      return r;
    });
    res.status(201).json({ success: true, data });
  },
);
contactAutomationRouter.patch(
  "/:id/reminders/:reminderId",
  requirePermission("contacts.reminders.manage"),
  async (req, res) => {
    const { organizationId, userId } = res.locals.authorization;
    const contactId = z.string().uuid().parse(req.params.id);
    const id = z.string().uuid().parse(req.params.reminderId);
    await prisma.$transaction(async (tx) => {
      const r = await tx.contactFollowUp.updateMany({
        where: {
          id,
          organizationId,
          contactId,
          contact: { organizationId },
          completedAt: null,
        },
        data: { completedAt: new Date() },
      });
      if (!r.count) throw new AppError("Not found", 404);
      await tx.contactCrmActivity.create({
        data: {
          contactId,
          actorId: userId,
          kind: "FOLLOW_UP_COMPLETED",
          detail: id,
        },
      });
    });
    res.json({ success: true });
  },
);
contactAutomationRouter.use(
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
