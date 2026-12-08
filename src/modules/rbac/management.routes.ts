import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../../shared/prisma";
import bcrypt from "bcryptjs";
import { authMiddleware } from "../../../shared/auth";
import { loadAuthorization } from "./permission.middleware";
import { PERMISSIONS, PLATFORM_ONLY } from "./permission-catalog";
import { presenceRedis } from "../agent-presence/agent-presence.runtime";
import type { Authorization } from "./permission.service";

const router = Router();
const reserved = new Set([
  "ADMIN",
  "MANAGER",
  "SUPERVISOR",
  "AGENT",
  "SALES",
  "REPORT_VIEWER",
  "SUPER_ADMIN",
]);
const keys = z.array(z.enum(PERMISSIONS)).max(59);
const roleInput = z.object({
  name: z
    .string()
    .trim()
    .min(2)
    .max(100)
    .regex(/^[A-Z][A-Z0-9_]*$/),
  description: z.string().trim().max(255),
  permissions: keys,
});
const assignmentInput = z.object({
  roleIds: z.array(z.string().uuid()).max(30),
});
class RbacError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
router.use(authMiddleware, loadAuthorization);
router.use(async (req, res, next) => {
  const a = res.locals.authorization as Authorization;
  if (!a.platformAdmin) {
    res.status(403).json({
      success: false,
      message: "Platform administrator required during RBAC rollout",
    });
    return;
  }
  try {
    const write = req.method !== "GET";
    const script =
      "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n";
    const prefix = `rbac:limit:${write ? "write" : "read"}:${Math.floor(Date.now() / 60000)}`;
    const user = Number(
      await presenceRedis.eval(script, 1, `${prefix}:user:${a.userId}`),
    );
    const org = Number(
      await presenceRedis.eval(script, 1, `${prefix}:org:${a.organizationId}`),
    );
    if (user > (write ? 20 : 120) || org > (write ? 100 : 600)) {
      res.set("Retry-After", "60").status(429).json({
        success: false,
        message: "Rate limit exceeded",
      });
      return;
    }
    next();
  } catch {
    res
      .status(503)
      .json({ success: false, message: "Rate limiter unavailable" });
  }
});

const include = {
  permissions: { include: { permission: true } },
  _count: { select: { assignments: true } },
} as const;
const ok = (res: any, data: unknown) => res.json({ success: true, data });

router.get("/permissions", async (_req, res) =>
  ok(
    res,
    await prisma.permission.findMany({
      where: { key: { in: [...PERMISSIONS] } },
      orderBy: { key: "asc" },
    }),
  ),
);
router.get("/roles", async (_req, res) =>
  ok(
    res,
    await prisma.role.findMany({
      where: { organizationId: res.locals.authorization.organizationId },
      include,
      orderBy: { name: "asc" },
      take: 500,
    }),
  ),
);

router.get("/users", async (req, res) => {
  const page = Math.max(1, Math.min(10000, Number(req.query.page) || 1));
  const search = String(req.query.search || "").slice(0, 120);
  const where = {
    organizationId: res.locals.authorization.organizationId,
    OR: [
      {
        name: {
          contains: search,
        },
      },
      { email: { contains: search } },
    ],
  };
  const [total, items] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      skip: (Math.floor(page) - 1) * 20,
      take: 20,
      orderBy: { id: "asc" },
      select: {
        id: true,
        name: true,
        email: true,
        status: true,
        role: true,
        roleAssignments: {
          select: { roleId: true },
        },
      },
    }),
  ]);
  ok(res, { total, items });
});

router.post("/users", async (req, res) => {
  const a = res.locals.authorization as Authorization;
  const input = z
    .object({
      name: z.string().trim().min(2).max(120),
      email: z.email().trim().toLowerCase(),
      password: z.string().min(12).max(128),
      status: z.enum(["ACTIVE", "SUSPENDED"]),
      role: z.enum(["AGENT", "SUPERVISOR", "ADMIN"]),
      roleIds: z.array(z.string().uuid()).min(1).max(30),
    })
    .strict()
    .parse(req.body);
  const ids = [...new Set(input.roleIds)];
  const passwordHash = await bcrypt.hash(input.password, 12);
  const user = await prisma.$transaction(
    async (tx) => {
      const roles = await tx.role.findMany({
        where: { organizationId: a.organizationId, id: { in: ids } },
        include,
      });
      if (
        roles.length !== ids.length ||
        roles.some((r) =>
          r.permissions.some((p) => PLATFORM_ONLY.has(p.permission.key)),
        )
      )
        throw new RbacError(400, "Invalid roles");
      if (input.role === "ADMIN" && !roles.some((r) => r.name === "ADMIN"))
        throw new RbacError(400, "Legacy administrator must retain ADMIN");
      const user = await tx.user.create({
        data: {
          organizationId: a.organizationId,
          name: input.name,
          email: input.email,
          passwordHash,
          role: input.role,
          status: input.status,
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          status: true,
        },
      });

      await tx.userRoleAssignment.createMany({
        data: ids.map((roleId) => ({
          organizationId: a.organizationId,
          userId: user.id,
          roleId,
        })),
      });
      await tx.permissionAuditLog.create({
        data: {
          organizationId: a.organizationId,
          actorUserId: a.userId,
          action: "USER_ROLES_UPDATED",
          targetId: user.id,
          details: {
            before: [],
            after: ids,
          },
        },
      });
      return user;
    },
    { isolationLevel: "Serializable" },
  );
  res.status(201).json({ success: true, data: user });
});

router.post("/roles", async (req, res) => {
  const a = res.locals.authorization as Authorization;
  const input = roleInput.parse(req.body);
  if (reserved.has(input.name)) throw new RbacError(400, "Reserved role name");
  if (input.permissions.some((k) => PLATFORM_ONLY.has(k)))
    throw new RbacError(400, "Platform permission cannot be assigned");
  const result = await prisma.$transaction(async (tx) => {
    const permissions = await tx.permission.findMany({
      where: { key: { in: [...new Set(input.permissions)] } },
    });
    if (permissions.length !== new Set(input.permissions).size)
      throw new RbacError(400, "Unknown permission");
    const role = await tx.role.create({
      data: {
        organizationId: a.organizationId,
        name: input.name,
        description: input.description,
        permissions: {
          create: permissions.map((p) => ({ permissionId: p.id })),
        },
      },
    });
    await tx.permissionAuditLog.create({
      data: {
        organizationId: a.organizationId,
        actorUserId: a.userId,
        action: "ROLE_CREATED",
        targetId: role.id,
        details: input,
      },
    });
    return role;
  });
  ok(res, result);
});

router.patch("/roles/:id", async (req, res) => {
  const a = res.locals.authorization as Authorization;
  const input = roleInput.parse(req.body);
  if (input.permissions.some((k) => PLATFORM_ONLY.has(k)))
    throw new RbacError(400, "Platform permission cannot be assigned");
  await prisma.$transaction(async (tx) => {
    const role = await tx.role.findFirst({
      where: {
        id: req.params.id,
        organizationId: a.organizationId,
      },
      include,
    });
    if (!role) throw new RbacError(404, "Role not found");
    if (
      role.name === "ADMIN" ||
      (reserved.has(role.name) && input.name !== role.name) ||
      (!reserved.has(role.name) && reserved.has(input.name))
    )
      throw new RbacError(400, "Protected role");
    const permissions = await tx.permission.findMany({
      where: { key: { in: [...new Set(input.permissions)] } },
    });
    if (permissions.length !== new Set(input.permissions).size)
      throw new RbacError(400, "Unknown permission");
    await tx.role.update({
      where: { id: role.id },
      data: {
        name: input.name,
        description: input.description,
        permissions: {
          deleteMany: {},
          create: permissions.map((p) => ({ permissionId: p.id })),
        },
      },
    });
    await tx.permissionAuditLog.create({
      data: {
        organizationId: a.organizationId,
        actorUserId: a.userId,
        action: "ROLE_UPDATED",
        targetId: role.id,
        details: {
          before: role.permissions.map((p) => p.permission.key),
          after: input,
        },
      },
    });
  });
  ok(res, null);
});

router.delete("/roles/:id", async (req, res) => {
  const a = res.locals.authorization as Authorization;
  await prisma.$transaction(
    async (tx) => {
      const role = await tx.role.findFirst({
        where: { id: req.params.id, organizationId: a.organizationId },
        include,
      });
      if (!role) throw new RbacError(404, "Role not found");
      if (reserved.has(role.name) || role._count.assignments)
        throw new RbacError(409, "Protected or assigned role");
      await tx.role.delete({ where: { id: role.id } });
      await tx.permissionAuditLog.create({
        data: {
          organizationId: a.organizationId,
          actorUserId: a.userId,
          action: "ROLE_DELETED",
          targetId: role.id,
          details: {
            name: role.name,
          },
        },
      });
    },
    { isolationLevel: "Serializable" },
  );
  ok(res, null);
});

router.put("/users/:id/roles", async (req, res) => {
  const a = res.locals.authorization as Authorization;
  const ids = [...new Set(assignmentInput.parse(req.body).roleIds)];
  await prisma.$transaction(
    async (tx) => {
      const user = await tx.user.findFirst({
        where: {
          id: req.params.id,
          organizationId: a.organizationId,
        },
      });
      if (!user) throw new RbacError(404, "User not found");

      if (
        user.role === "SUPER_ADMIN" ||
        user.id === a.userId ||
        user.status !== "ACTIVE"
      )
        throw new RbacError(400, "Protected or inactive user");
      const roles = await tx.role.findMany({
        where: {
          organizationId: a.organizationId,
          id: { in: ids },
        },
        include,
      });

      if (
        roles.length !== ids.length ||
        roles.some((r) =>
          r.permissions.some((p) => PLATFORM_ONLY.has(p.permission.key)),
        )
      )
        throw new RbacError(400, "Invalid roles");
      const before = await tx.userRoleAssignment.findMany({
        where: { organizationId: a.organizationId, userId: user.id },
      });
      if (user.role === "ADMIN" && !roles.some((r) => r.name === "ADMIN"))
        throw new RbacError(
          400,
          "Legacy administrator must retain ADMIN during rollout",
        );
      await tx.userRoleAssignment.deleteMany({
        where: { organizationId: a.organizationId, userId: user.id },
      });
      if (ids.length)
        await tx.userRoleAssignment.createMany({
          data: ids.map((roleId) => ({
            organizationId: a.organizationId,
            userId: user.id,
            roleId,
          })),
        });
      await tx.permissionAuditLog.create({
        data: {
          organizationId: a.organizationId,
          actorUserId: a.userId,
          action: "USER_ROLES_UPDATED",
          targetId: user.id,
          details: {
            before: before.map((r) => r.roleId),
            after: ids,
          },
        },
      });
    },
    { isolationLevel: "Serializable" },
  );
  ok(res, null);
});

router.use((error: any, _req: any, res: any, next: any) => {
  if (error instanceof RbacError)
    return res
      .status(error.status)
      .json({ success: false, message: error.message });
  if (error instanceof z.ZodError)
    return res.status(400).json({ success: false, message: "Invalid input" });
  if (["P2002", "P2003", "P2034"].includes(error?.code))
    return res.status(409).json({
      success: false,
      message: "Conflicting change; refresh and retry",
    });
  next(error);
});
export default router;
