import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../../../shared/prisma";
import type { Prisma } from "../../../../generated/prisma/client";
import { requirePermission } from "../../rbac/permission.middleware";
export const contactSegmentsRouter = Router();
const uuid = z.string().uuid();
const paging = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(20),
});
const rule = z.discriminatedUnion("field", [
  z.object({
    field: z.literal("status"),
    value: z.enum(["ACTIVE", "ARCHIVED", "BLOCKED"]),
  }),
  z.object({
    field: z.enum(["displayName", "company", "phone", "email"]),
    value: z.string().trim().min(1).max(150),
  }),
  z.object({
    field: z.literal("channel"),
    value: z.enum(["WHATSAPP", "FACEBOOK", "INSTAGRAM"]),
  }),
]);
export const rules = z.object({
  mode: z.enum(["AND", "OR"]),
  conditions: z.array(rule).min(1).max(10),
});
const input = z.object({ name: z.string().trim().min(1).max(100), rules });
export function predicate(
  r: z.infer<typeof rules>,
  organizationId: string,
): Prisma.ContactWhereInput {
  const conditions: Prisma.ContactWhereInput[] = r.conditions.map((c) => {
    if (c.field === "status") return { status: c.value };
    if (c.field === "channel")
      return { identities: { some: { organizationId, channel: c.value } } };
    return { [c.field]: { contains: c.value } };
  });
  return r.mode === "AND" ? { AND: conditions } : { OR: conditions };
}
contactSegmentsRouter.use("/segments", requirePermission("contacts.view"));
contactSegmentsRouter.get("/segments", async (req, res) => {
  const organizationId = res.locals.authorization.organizationId as string;
  const { page, perPage } = paging.parse(req.query);
  const where = { organizationId };
  const [data, total] = await prisma.$transaction([
    prisma.contactSegment.findMany({
      where,
      skip: (page - 1) * perPage,
      take: perPage,
      orderBy: [{ name: "asc" }, { id: "asc" }],
    }),
    prisma.contactSegment.count({ where }),
  ]);
  res.json({ success: true, data, pagination: { page, perPage, total } });
});
contactSegmentsRouter.post(
  "/segments",
  requirePermission("contacts.update"),
  async (req, res) => {
    const organizationId = res.locals.authorization.organizationId as string;
    const data = input.parse(req.body);
    const item = await prisma.contactSegment.create({
      data: { organizationId, ...data },
    });
    res.status(201).json({ success: true, data: item });
  },
);
contactSegmentsRouter.patch(
  "/segments/:segmentId",
  requirePermission("contacts.update"),
  async (req, res) => {
    const organizationId = res.locals.authorization.organizationId as string;
    const id = uuid.parse(req.params.segmentId);
    const data = input.parse(req.body);
    const r = await prisma.contactSegment.updateMany({
      where: { id, organizationId },
      data,
    });
    res.status(r.count ? 200 : 404).json({ success: !!r.count });
  },
);
contactSegmentsRouter.delete(
  "/segments/:segmentId",
  requirePermission("contacts.update"),
  async (req, res) => {
    const organizationId = res.locals.authorization.organizationId as string;
    const id = uuid.parse(req.params.segmentId);
    const r = await prisma.contactSegment.deleteMany({
      where: { id, organizationId },
    });
    res.status(r.count ? 200 : 404).json({ success: !!r.count });
  },
);
contactSegmentsRouter.get("/segments/:segmentId/contacts", async (req, res) => {
  const organizationId = res.locals.authorization.organizationId as string;
  const id = uuid.parse(req.params.segmentId);
  const q = paging
    .extend({
      search: z.string().max(255).optional(),
      status: z.enum(["ACTIVE", "ARCHIVED", "BLOCKED"]).optional(),
      sort: z
        .enum(["newest", "oldest", "name_asc", "name_desc"])
        .default("newest"),
    })
    .parse(req.query);
  const segment = await prisma.contactSegment.findFirst({
    where: { id, organizationId },
  });
  if (!segment) {
    res.status(404).json({ success: false, message: "Segment not found" });
    return;
  }
  const where: Prisma.ContactWhereInput = {
    organizationId,
    AND: [
      predicate(rules.parse(segment.rules), organizationId),
      ...(q.status ? [{ status: q.status }] : []),
      ...(q.search
        ? [
            {
              OR: [
                { displayName: { contains: q.search } },
                { phone: { contains: q.search } },
                { email: { contains: q.search } },
                { company: { contains: q.search } },
              ],
            },
          ]
        : []),
    ],
  };
  const orderBy: Prisma.ContactOrderByWithRelationInput[] = [
    q.sort === "name_asc"
      ? { displayName: "asc" }
      : q.sort === "name_desc"
        ? { displayName: "desc" }
        : { createdAt: q.sort === "oldest" ? "asc" : "desc" },
    { id: "asc" },
  ];
  const [contacts, total] = await prisma.$transaction([
    prisma.contact.findMany({
      where,
      include: { identities: true },
      orderBy,
      skip: (q.page - 1) * q.perPage,
      take: q.perPage,
    }),
    prisma.contact.count({ where }),
  ]);
  res.json({
    success: true,
    data: {
      contacts,
      pagination: {
        page: q.page,
        perPage: q.perPage,
        total,
        totalPages: Math.ceil(total / q.perPage),
      },
    },
  });
});
contactSegmentsRouter.get(
  "/:id/notes",
  requirePermission("contacts.view"),
  async (req, res) => {
    const organizationId = res.locals.authorization.organizationId as string;
    const contactId = uuid.parse(req.params.id);
    const { page, perPage } = paging.parse(req.query);
    const where = { contactId, contact: { organizationId } };
    const [data, total] = await prisma.$transaction([
      prisma.contactCrmNote.findMany({
        where,
        skip: (page - 1) * perPage,
        take: perPage,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      }),
      prisma.contactCrmNote.count({ where }),
    ]);
    res.json({
      success: true,
      data: data.map((n) => ({
        ...n,
        canEdit: n.authorId === res.locals.authorization.userId,
      })),
      pagination: { page, perPage, total },
    });
  },
);
const note = z.object({ body: z.string().trim().min(1).max(5000) });
contactSegmentsRouter.post(
  "/:id/notes",
  requirePermission("contacts.view"),
  requirePermission("contacts.update"),
  async (req, res) => {
    const { organizationId, userId } = res.locals.authorization;
    const contactId = uuid.parse(req.params.id);
    const { body } = note.parse(req.body);
    const c = await prisma.contact.findFirst({
      where: { id: contactId, organizationId },
      select: { id: true },
    });
    if (!c) {
      res.status(404).json({ success: false });
      return;
    }
    const data = await prisma.contactCrmNote.create({
      data: { contactId, authorId: userId, body },
    });
    res.status(201).json({ success: true, data });
  },
);
contactSegmentsRouter.patch(
  "/:id/notes/:noteId",
  requirePermission("contacts.view"),
  requirePermission("contacts.update"),
  async (req, res) => {
    const { organizationId, userId } = res.locals.authorization;
    const contactId = uuid.parse(req.params.id);
    const id = uuid.parse(req.params.noteId);
    const data = note.parse(req.body);
    const r = await prisma.contactCrmNote.updateMany({
      where: { id, contactId, authorId: userId, contact: { organizationId } },
      data,
    });
    res.status(r.count ? 200 : 404).json({ success: !!r.count });
  },
);
contactSegmentsRouter.use(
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
    if ((err as { code?: string })?.code === "P2002") {
      res
        .status(409)
        .json({ success: false, message: "Segment name already exists" });
      return;
    }
    next(err);
  },
);
