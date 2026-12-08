import { Router } from "express";
import { z } from "zod";
import bcrypt from "bcryptjs";
import prisma from "../../../../shared/prisma";
import {
  platformAuth,
  requirePlatformPermission,
  PlatformRequest,
} from "../auth/platform-auth.middleware";
const router = Router();
const roles = z.enum(["OWNER", "ADMIN", "SUPPORT", "BILLING"]);
const assignable = z.enum(["ADMIN", "SUPPORT", "BILLING"]);
const status = z.enum(["ACTIVE", "SUSPENDED"]);
const password = z
  .string()
  .min(12)
  .refine(
    (v) => Buffer.byteLength(v, "utf8") <= 72,
    "Password exceeds 72 bytes",
  );
const fields = z.object({
  name: z.string().trim().min(2).max(150),
  email: z.email().trim().toLowerCase().max(191),
  role: assignable,
  status: status.default("ACTIVE"),
});
const select = {
  id: true,
  name: true,
  email: true,
  role: true,
  status: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
} as const;
const perm = (code: string) => requirePlatformPermission("platform." + code);
router.use(platformAuth); 
router.use((req: PlatformRequest, res, next) => {
  if (req.platformUser?.role !== "OWNER") {
    res.status(403).json({ success: false, code: "OWNER_REQUIRED" });
    return;
  }
  next();
});
router.get("/users", perm("users.view"), async (req, res) => {
  const q = z
    .object({
      page: z.coerce.number().int().min(1).max(100000).default(1),
      search: z.string().max(191).default(""),
      status: status.optional(),
      role: roles.optional(),
    })
    .parse(req.query);
  const where = {
    ...(q.status ? { status: q.status } : {}),
    ...(q.role ? { role: q.role } : {}),
    ...(q.search
      ? {
          OR: [
            { name: { contains: q.search } },
            { email: { contains: q.search } },
          ],
        }
      : {}),
  };
  const [items, total] = await prisma.$transaction([
    prisma.platformUser.findMany({
      where,
      select,
      skip: (q.page - 1) * 20,
      take: 20,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    }),
    prisma.platformUser.count({ where }),
  ]);
  res.json({ success: true, data: { items, total } });
});
router.get("/users/:id", perm("users.view"), async (req, res) => {
  const item = await prisma.platformUser.findUnique({
    where: { id: z.uuid().parse(req.params.id) },
    select,
  });
  if (!item) {
    res.sendStatus(404);
    return;
  }
  res.json({ success: true, data: item });
});
router.post(
  "/users",
  perm("users.manage"),
  async (req: PlatformRequest, res) => {
    const { password: secret, ...data } = fields
      .extend({ password })
      .parse(req.body);
    const passwordHash = await bcrypt.hash(secret, 12);
    const item = await prisma.$transaction(async (tx) => {
      const u = await tx.platformUser.create({
        data: { ...data, passwordHash },
        select,
      });
      await tx.platformAuditLog.create({
        data: {
          platformUserId: req.platformUser!.id,
          action: "platform_user.create",
          entityType: "PlatformUser",
          entityId: u.id,
          metadata: { role: u.role, status: u.status },
        },
      });
      return u;
    });
    res.status(201).json({ success: true, data: item });
  },
);
router.patch(
  "/users/:id",
  perm("users.manage"),
  async (req: PlatformRequest, res) => {
    const id = z.uuid().parse(req.params.id),
      data = fields.parse(req.body);
    const item = await prisma.$transaction(
      async (tx) => {
        const old = await tx.platformUser.findUnique({ where: { id }, select });
        if (!old || old.role === "OWNER") return null;
        const u = await tx.platformUser.update({ where: { id }, data, select });
        await tx.platformSession.updateMany({
          where: { platformUserId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await tx.platformAuditLog.create({
          data: {
            platformUserId: req.platformUser!.id,
            action: "platform_user.update",
            entityType: "PlatformUser",
            entityId: id,
            metadata: { oldRole: old.role, role: u.role, status: u.status },
          },
        });
        return u;
      },
      { isolationLevel: "Serializable" },
    );
    if (!item) {
      res.status(409).json({ success: false, code: "USER_NOT_EDITABLE" });
      return;
    }
    res.json({ success: true, data: item });
  },
);
router.post(
  "/users/:id/reset-password",
  perm("users.manage"),
  async (req: PlatformRequest, res) => {
    const id = z.uuid().parse(req.params.id),
      secret = z.object({ password }).parse(req.body).password,
      passwordHash = await bcrypt.hash(secret, 12);
    const ok = await prisma.$transaction(async (tx) => {
      const result = await tx.platformUser.updateMany({
        where: { id, role: { not: "OWNER" } },
        data: { passwordHash },
      });
      if (!result.count) return false;
      await tx.platformSession.updateMany({
        where: { platformUserId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.platformAuditLog.create({
        data: {
          platformUserId: req.platformUser!.id,
          action: "platform_user.password_reset",
          entityType: "PlatformUser",
          entityId: id,
        },
      });
      return true;
    });
    if (!ok) {
      res.status(409).json({ success: false, code: "USER_NOT_EDITABLE" });
      return;
    }
    res.json({ success: true, data: true });
  },
);
router.get("/permissions", perm("permissions.view"), async (_req, res) => {
  res.json({
    success: true,
    data: await prisma.platformPermission.findMany({
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true, description: true },
    }),
  });
});
router.get("/roles", perm("permissions.view"), async (_req, res) => {
  const grants = await prisma.platformRolePermission.findMany({
    select: { role: true, permissionId: true },
  });
  res.json({
    success: true,
    data: roles.options.map((role) => ({
      role,
      permissionIds: grants
        .filter((g) => g.role === role)
        .map((g) => g.permissionId),
    })),
  });
});
router.put(
  "/roles/:role/permissions",
  perm("permissions.manage"),
  async (req: PlatformRequest, res) => {
    const role = assignable.parse(req.params.role),
      ids = [
        ...new Set(
          z
            .object({ permissionIds: z.array(z.uuid()).max(500) })
            .parse(req.body).permissionIds,
        ),
      ];
    const ok = await prisma.$transaction(
      async (tx) => {
        const permissions = await tx.platformPermission.findMany({
          where: { id: { in: ids } },
          select: { id: true, code: true },
        });
        if (
          permissions.length !== ids.length ||
          permissions.some((p) =>
            /^platform\.(users|permissions|settings)\./.test(p.code),
          )
        )
          return false;
        const old = await tx.platformRolePermission.findMany({
          where: { role },
          select: { permissionId: true },
        });
        await tx.platformRolePermission.deleteMany({ where: { role } });
        if (ids.length)
          await tx.platformRolePermission.createMany({
            data: ids.map((permissionId) => ({ role, permissionId })),
          });
        await tx.platformSession.updateMany({
          where: { platformUser: { role }, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await tx.platformAuditLog.create({
          data: {
            platformUserId: req.platformUser!.id,
            action: "platform_role.permissions_update",
            entityType: "PlatformRole",
            entityId: role,
            metadata: {
              previous: old.map((p) => p.permissionId),
              current: ids,
            },
          },
        });
        return true;
      },
      { isolationLevel: "Serializable" },
    );
    if (!ok) {
      res
        .status(422)
        .json({ success: false, code: "INVALID_OR_RESTRICTED_PERMISSION" });
      return;
    }
    res.json({ success: true, data: true });
  },
);
router.use(
  (
    err: unknown,
    _req: unknown,
    res: import("express").Response,
    next: import("express").NextFunction,
  ) => {
    if (err instanceof z.ZodError) {
      res
        .status(422)
        .json({
          success: false,
          code: "INVALID_INPUT",
          message: err.issues.map((i) => i.message).join("; "),
        });
      return;
    }
    if (
      typeof err === "object" &&
      err !== null &&
      "code" in err &&
      ["P2002", "P2034"].includes(String(err.code))
    ) {
      res.status(409).json({ success: false, code: "CONFLICT_RETRY" });
      return;
    }
    next(err);
  },
);
export default router;
