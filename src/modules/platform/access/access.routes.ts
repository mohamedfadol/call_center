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
// Access administration is deliberately restricted to existing platform owners.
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
      const r = await tx.platformRole.findUniqueOrThrow({
        where: { code: u.role },
      });
      await tx.platformUserRoleAssignment.create({
        data: { userId: u.id, roleId: r.id },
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
        const u = await tx.platformUser.update({
          where: { id },
          data: { name: data.name, email: data.email, status: data.status },
          select,
        });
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
const roleFields = z.object({
  name: z.string().trim().min(2).max(150),
  description: z.string().max(500).nullable().optional(),
  active: z.boolean(),
});
const roleCode = z.string().regex(/^[A-Z][A-Z0-9_]{1,99}$/);
const permissionFields = z.object({
  name: z.string().trim().min(2).max(150),
  description: z.string().max(500).nullable().optional(),
});
const customCode = z
  .string()
  .max(100)
  .regex(/^platform\.custom\.[a-z][a-z0-9_.]*$/);
const idsSchema = z.array(z.uuid()).max(500);
const audit = (
  req: PlatformRequest,
  action: string,
  entityType: string,
  entityId: string,
) => ({ platformUserId: req.platformUser!.id, action, entityType, entityId });
router.get("/permissions", perm("permissions.view"), async (_req, res) => {
  res.json({
    success: true,
    data: await prisma.platformPermission.findMany({
      orderBy: { code: "asc" },
    }),
  });
});
router.get("/roles", perm("permissions.view"), async (_req, res) => {
  const rows = await prisma.platformRole.findMany({
    include: {
      permissions: { select: { permissionId: true } },
      _count: { select: { users: true } },
    },
    orderBy: { code: "asc" },
  });
  res.json({
    success: true,
    data: rows.map((r) => ({
      ...r,
      permissionIds: r.permissions.map((p) => p.permissionId),
    })),
  });
});
router.post(
  "/roles",
  perm("permissions.manage"),
  async (req: PlatformRequest, res) => {
    const data = roleFields.extend({ code: roleCode }).parse(req.body);
    const r = await prisma.$transaction(async (tx) => {
      const r = await tx.platformRole.create({ data });
      await tx.platformAuditLog.create({
        data: audit(req, "platform_role.create", "PlatformRole", r.id),
      });
      return r;
    });
    res.status(201).json({ success: true, data: r });
  },
);
router.patch(
  "/roles/:id",
  perm("permissions.manage"),
  async (req: PlatformRequest, res) => {
    const id = z.uuid().parse(req.params.id),
      data = roleFields.parse(req.body);
    const ok = await prisma.$transaction(
      async (tx) => {
        const r = await tx.platformRole.findUnique({ where: { id } });
        if (!r || r.code === "OWNER" || (r.isSystem && !data.active))
          return false;
        await tx.platformRole.update({ where: { id }, data });
        await tx.platformSession.updateMany({
          where: {
            revokedAt: null,
            platformUser: { roleAssignments: { some: { roleId: id } } },
          },
          data: { revokedAt: new Date() },
        });
        await tx.platformAuditLog.create({
          data: audit(req, "platform_role.update", "PlatformRole", id),
        });
        return true;
      },
      { isolationLevel: "Serializable" },
    );
    res.status(ok ? 200 : 409).json({ success: ok, data: ok });
  },
);
router.delete(
  "/roles/:id",
  perm("permissions.manage"),
  async (req: PlatformRequest, res) => {
    const id = z.uuid().parse(req.params.id);
    const ok = await prisma.$transaction(
      async (tx) => {
        const r = await tx.platformRole.findUnique({
          where: { id },
          include: { _count: { select: { users: true } } },
        });
        if (!r || r.isSystem || r._count.users) return false;
        await tx.platformRole.update({
          where: { id },
          data: { active: false },
        });
        await tx.platformAuditLog.create({
          data: audit(req, "platform_role.archive", "PlatformRole", id),
        });
        return true;
      },
      { isolationLevel: "Serializable" },
    );
    res.status(ok ? 200 : 409).json({ success: ok, data: ok });
  },
);
router.put(
  "/roles/:id/permissions",
  perm("permissions.manage"),
  async (req: PlatformRequest, res) => {
    const id = z.uuid().parse(req.params.id),
      ids = [
        ...new Set(
          z.object({ permissionIds: idsSchema }).parse(req.body).permissionIds,
        ),
      ];
    const ok = await prisma.$transaction(
      async (tx) => {
        const r = await tx.platformRole.findUnique({ where: { id } });
        if (!r || r.code === "OWNER") return false;
        const ps = await tx.platformPermission.findMany({
          where: { id: { in: ids } },
        });
        if (
          ps.length !== ids.length ||
          ps.some((p) =>
            /^platform\.(users|permissions|settings)\./.test(p.code),
          )
        )
          return false;
        await tx.platformDynamicRolePermission.deleteMany({
          where: { roleId: id },
        });
        if (ids.length)
          await tx.platformDynamicRolePermission.createMany({
            data: ids.map((permissionId) => ({ roleId: id, permissionId })),
          });
        await tx.platformSession.updateMany({
          where: {
            revokedAt: null,
            platformUser: { roleAssignments: { some: { roleId: id } } },
          },
          data: { revokedAt: new Date() },
        });
        await tx.platformAuditLog.create({
          data: {
            ...audit(req, "platform_role.grants", "PlatformRole", id),
            metadata: { permissionIds: ids },
          },
        });
        return true;
      },
      { isolationLevel: "Serializable" },
    );
    res.status(ok ? 200 : 422).json({ success: ok, data: ok });
  },
);
router.post(
  "/permissions",
  perm("permissions.manage"),
  async (req: PlatformRequest, res) => {
    const data = permissionFields.extend({ code: customCode }).parse(req.body);
    const p = await prisma.$transaction(async (tx) => {
      const p = await tx.platformPermission.create({ data });
      const owner = await tx.platformRole.findUniqueOrThrow({
        where: { code: "OWNER" },
      });
      await tx.platformDynamicRolePermission.create({
        data: { roleId: owner.id, permissionId: p.id },
      });
      await tx.platformAuditLog.create({
        data: audit(
          req,
          "platform_permission.create",
          "PlatformPermission",
          p.id,
        ),
      });
      return p;
    });
    res.status(201).json({ success: true, data: p });
  },
);
router.patch(
  "/permissions/:id",
  perm("permissions.manage"),
  async (req: PlatformRequest, res) => {
    const id = z.uuid().parse(req.params.id),
      data = permissionFields.parse(req.body);
    await prisma.$transaction(async (tx) => {
      await tx.platformPermission.update({ where: { id }, data });
      await tx.platformAuditLog.create({
        data: audit(
          req,
          "platform_permission.update",
          "PlatformPermission",
          id,
        ),
      });
    });
    res.json({ success: true, data: true });
  },
);
router.delete(
  "/permissions/:id",
  perm("permissions.manage"),
  async (req: PlatformRequest, res) => {
    const id = z.uuid().parse(req.params.id);
    const ok = await prisma.$transaction(
      async (tx) => {
        const p = await tx.platformPermission.findUnique({
          where: { id },
          include: { dynamicRoles: { include: { role: true } }, roles: true },
        });
        if (
          !p ||
          !p.code.startsWith("platform.custom.") ||
          p.roles.length ||
          p.dynamicRoles.some((g) => g.role.code !== "OWNER")
        )
          return false;
        await tx.platformDynamicRolePermission.deleteMany({
          where: { permissionId: id },
        });
        await tx.platformPermission.delete({ where: { id } });
        await tx.platformAuditLog.create({
          data: audit(
            req,
            "platform_permission.delete",
            "PlatformPermission",
            id,
          ),
        });
        return true;
      },
      { isolationLevel: "Serializable" },
    );
    res.status(ok ? 200 : 409).json({ success: ok, data: ok });
  },
);
router.get("/users/:id/roles", perm("users.view"), async (req, res) => {
  res.json({
    success: true,
    data: await prisma.platformUserRoleAssignment.findMany({
      where: { userId: z.uuid().parse(req.params.id) },
      select: { roleId: true },
    }),
  });
});
router.put(
  "/users/:id/roles",
  perm("users.manage"),
  async (req: PlatformRequest, res) => {
    const id = z.uuid().parse(req.params.id),
      ids = [
        ...new Set(z.object({ roleIds: idsSchema }).parse(req.body).roleIds),
      ];
    const ok = await prisma.$transaction(
      async (tx) => {
        const u = await tx.platformUser.findUnique({ where: { id } });
        if (!u || u.role === "OWNER") return false;
        const rs = await tx.platformRole.findMany({
          where: { id: { in: ids }, active: true, code: { not: "OWNER" } },
        });
        if (rs.length !== ids.length) return false;
        await tx.platformUserRoleAssignment.deleteMany({
          where: { userId: id },
        });
        if (ids.length)
          await tx.platformUserRoleAssignment.createMany({
            data: ids.map((roleId) => ({ userId: id, roleId })),
          });
        await tx.platformSession.updateMany({
          where: { platformUserId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await tx.platformAuditLog.create({
          data: {
            ...audit(req, "platform_user.roles", "PlatformUser", id),
            metadata: { roleIds: ids },
          },
        });
        return true;
      },
      { isolationLevel: "Serializable" },
    );
    res.status(ok ? 200 : 422).json({ success: ok, data: ok });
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
