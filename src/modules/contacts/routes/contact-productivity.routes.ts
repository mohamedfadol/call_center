import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../../../shared/prisma";
import { requirePermission } from "../../rbac/permission.middleware";
import type { Prisma } from "../../../../generated/prisma/client";
export const contactProductivityRouter = Router();
const ids = z.array(z.string().uuid()).min(1).max(100);
const status = z.enum(["ACTIVE", "ARCHIVED", "BLOCKED"]);
const row = z
  .object({
    displayName: z.string().trim().min(1).max(150),
    phone: z
      .string()
      .trim()
      .regex(/^\+[1-9]\d{6,14}$/)
      .nullable(),
    email: z.string().trim().email().max(255).nullable(),
    company: z.string().trim().max(150).nullable(),
  })
  .refine((x) => x.phone || x.email, "Phone or email required");
contactProductivityRouter.post(
  "/bulk-status",
  requirePermission("contacts.update"),
  async (req, res) => {
    const { contactIds, status: next } = z
      .object({ contactIds: ids, status: z.enum(["ACTIVE", "ARCHIVED"]) })
      .parse(req.body);
    const result = await prisma.contact.updateMany({
      where: {
        organizationId: res.locals.authorization.organizationId,
        id: { in: contactIds },
        status: { not: "BLOCKED" },
      },
      data: { status: next },
    });
    res.json({ success: true, data: { updated: result.count } });
  },
);
contactProductivityRouter.post(
  "/import-csv",
  requirePermission("contacts.import.create"),
  async (req, res) => {
    const { rows } = z
      .object({ rows: z.array(z.unknown()).min(1).max(100) })
      .parse(req.body);
    const organizationId = res.locals.authorization.organizationId as string;
    const results = await prisma.$transaction(
      async (tx) => {
        const out: { row: number; status: string; message?: string }[] = [];
        for (const [i, input] of rows.entries()) {
          const parsed = row.safeParse(input);
          if (!parsed.success) {
            out.push({
              row: i + 2,
              status: "INVALID",
              message: parsed.error.issues.map((x) => x.message).join("; "),
            });
            continue;
          }
          const data = parsed.data;
          const or: Prisma.ContactWhereInput[] = [];
          if (data.phone) or.push({ phone: data.phone });
          if (data.email) or.push({ email: data.email });
          if (
            await tx.contact.findFirst({
              where: { organizationId, OR: or },
              select: { id: true },
            })
          ) {
            out.push({
              row: i + 2,
              status: "SKIPPED",
              message: "Duplicate phone or email",
            });
            continue;
          }
          await tx.contact.create({ data: { organizationId, ...data } });
          out.push({ row: i + 2, status: "CREATED" });
        }
        return out;
      },
      { timeout: 30000 },
    );
    res.json({ success: true, data: results });
  },
);
contactProductivityRouter.post(
  "/export-csv",
  requirePermission("contacts.view"),
  async (req, res) => {
    const q = z
      .object({
        contactIds: ids.optional(),
        search: z.string().max(255).optional(),
        status: status.optional(),
      })
      .parse(req.body);
    const where: Prisma.ContactWhereInput = {
      organizationId: res.locals.authorization.organizationId,
      ...(q.contactIds ? { id: { in: q.contactIds } } : {}),
      ...(q.status ? { status: q.status } : {}),
    };
    if (q.search)
      where.OR = [
        { displayName: { contains: q.search } },
        { firstName: { contains: q.search } },
        { lastName: { contains: q.search } },
        { phone: { contains: q.search } },
        { email: { contains: q.search } },
        { company: { contains: q.search } },
      ];
    const data = await prisma.contact.findMany({
      where,
      take: 10001,
      orderBy: { id: "asc" },
      select: {
        displayName: true,
        phone: true,
        email: true,
        company: true,
        status: true,
      },
    });
    if (data.length > 10000) {
      res
        .status(422)
        .json({ success: false, message: "Filter to at most 10000 contacts" });
      return;
    }
    const cell = (v: unknown) => {
      let s = String(v ?? "");
      if (/^[\s]*[=+\-@]|^[\t\r\n]/.test(s)) s = "'" + s;
      return '"' + s.replace(/"/g, '""') + '"';
    };
    res
      .type("text/csv")
      .attachment("contacts.csv")
      .send(
        "\ufeff" +
          [
            ["displayName", "phone", "email", "company", "status"],
            ...data.map((x) => [
              x.displayName,
              x.phone,
              x.email,
              x.company,
              x.status,
            ]),
          ]
            .map((r) => r.map(cell).join(","))
            .join("\r\n"),
      );
  },
);
contactProductivityRouter.use(
  (
    err: unknown,
    _req: import("express").Request,
    res: import("express").Response,
    next: import("express").NextFunction,
  ) => {
    if (err instanceof z.ZodError) {
      res.status(422).json({
        success: false,
        message: "Validation failed",
        errors: err.flatten(),
      });
      return;
    }
    next(err);
  },
);
