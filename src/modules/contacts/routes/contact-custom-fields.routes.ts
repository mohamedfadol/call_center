import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../../../shared/prisma";
import { requirePermission } from "../../rbac/permission.middleware";
import { AppError } from "../../../middleware/app-error";
import { validateCustomValue } from "../services/contact-custom-field-validation";
export const contactCustomFieldsRouter = Router();
const r = contactCustomFieldsRouter;
const uuid = z.string().uuid();
const definition = z
  .object({
    fieldKey: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/),
    label: z.string().trim().min(1).max(100),
    kind: z.enum([
      "TEXT",
      "NUMBER",
      "BOOLEAN",
      "DATE",
      "SELECT",
      "MULTISELECT",
    ]),
    options: z.array(z.string().trim().min(1).max(100)).max(50).default([]),
    required: z.boolean().default(false),
    position: z.number().int().min(0).max(10000).default(0),
  })
  .strict()
  .refine(
    (d) =>
      new Set(d.options).size === d.options.length &&
      (["SELECT", "MULTISELECT"].includes(d.kind)
        ? d.options.length > 0
        : d.options.length === 0),
    "Invalid options",
  );
r.get(
  "/custom-fields",
  requirePermission("contacts.customfields.manage"),
  async (_req, res) => {
    const organizationId = res.locals.authorization.organizationId;
    const data = await prisma.contactCustomField.findMany({
      where: { organizationId },
      orderBy: [{ position: "asc" }, { id: "asc" }],
      take: 100,
    });
    res.json({ success: true, data });
  },
);
r.post(
  "/custom-fields",
  requirePermission("contacts.customfields.manage"),
  async (req, res) => {
    const organizationId = res.locals.authorization.organizationId;
    const input = definition.parse(req.body);
    const data = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM organization WHERE id=${organizationId} FOR UPDATE`;
      if (
        (await tx.contactCustomField.count({ where: { organizationId } })) >=
        100
      )
        throw new AppError("Maximum 100 fields", 422);
      if (
        await tx.contactCustomField.findFirst({
          where: { organizationId, fieldKey: input.fieldKey },
        })
      )
        throw new AppError("Field key already exists", 409);
      return tx.contactCustomField.create({
        data: { organizationId, ...input },
      });
    });
    res.status(201).json({ success: true, data });
  },
);
r.patch(
  "/custom-fields/:fieldId",
  requirePermission("contacts.customfields.manage"),
  async (req, res) => {
    const organizationId = res.locals.authorization.organizationId;
    const id = uuid.parse(req.params.fieldId);
    const data = z
      .object({
        label: z.string().trim().min(1).max(100).optional(),
        required: z.boolean().optional(),
        active: z.boolean().optional(),
        position: z.number().int().min(0).max(10000).optional(),
      })
      .strict()
      .parse(req.body);
    const result = await prisma.contactCustomField.updateMany({
      where: { id, organizationId },
      data,
    });
    if (!result.count) throw new AppError("Field not found", 404);
    res.json({ success: true });
  },
);
r.get(
  "/:id/custom-fields",
  requirePermission("contacts.customfields.view"),
  async (req, res) => {
    const organizationId = res.locals.authorization.organizationId;
    const id = uuid.parse(req.params.id);
    if (
      !(await prisma.contact.findFirst({
        where: { id, organizationId },
        select: { id: true },
      }))
    )
      throw new AppError("Contact not found", 404);
    const data = await prisma.contactCustomField.findMany({
      where: { organizationId, active: true },
      orderBy: [{ position: "asc" }, { id: "asc" }],
      take: 100,
      include: {
        values: { where: { contactId: id }, select: { value: true } },
      },
    });
    res.json({
      success: true,
      data: data.map(({ values, ...f }) => ({
        ...f,
        value: values[0]?.value ?? null,
      })),
    });
  },
);
r.put(
  "/:id/custom-fields",
  requirePermission("contacts.customfields.view"),
  requirePermission("contacts.customfields.write"),
  async (req, res) => {
    const { organizationId, userId } = res.locals.authorization;
    const id = uuid.parse(req.params.id);
    const input = z
      .object({
        values: z
          .array(
            z
              .object({
                fieldId: uuid,
                value: z.union([
                  z.string().max(1000),
                  z.number(),
                  z.boolean(),
                  z.array(z.string().max(100)).max(50),
                  z.null(),
                ]),
              })
              .strict(),
          )
          .max(100),
      })
      .strict()
      .parse(req.body);
    const map = new Map(input.values.map((v) => [v.fieldId, v.value]));
    if (map.size !== input.values.length)
      throw new AppError("Duplicate field", 422);
    await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM contact WHERE id=${id} AND organizationId=${organizationId} FOR UPDATE`;
      if (!rows.length) throw new AppError("Contact not found", 404);
      const fields = await tx.contactCustomField.findMany({
        where: { organizationId, active: true },
      });
      if (fields.length !== map.size || fields.some((f) => !map.has(f.id)))
        throw new AppError(
          "Field definitions changed; reload the profile",
          409,
        );
      for (const f of fields) {
        const value = validateCustomValue(f, map.get(f.id));
        if (value === null)
          await tx.contactCustomFieldValue.deleteMany({
            where: { contactId: id, fieldId: f.id },
          });
        else
          await tx.contactCustomFieldValue.upsert({
            where: { contactId_fieldId: { contactId: id, fieldId: f.id } },
            create: { contactId: id, fieldId: f.id, value },
            update: { value },
          });
      }
      await tx.contactCrmActivity.create({
        data: {
          contactId: id,
          actorId: userId,
          kind: "CUSTOM_FIELDS_UPDATED",
          detail: "Custom field values updated",
        },
      });
    });
    res.json({ success: true });
  },
);
