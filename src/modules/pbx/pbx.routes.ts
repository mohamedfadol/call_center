import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "../../../shared/prisma";
import { authMiddleware } from "../../../shared/auth";
import {
  loadAuthorization,
  requirePlatformAdmin,
} from "../rbac/permission.middleware";
import { presenceRedis } from "../agent-presence/agent-presence.runtime";
import { encrypt } from "./pbx-crypto";
import { allowedHost, inventory, publicServer } from "./pbx-server.service";
const router = Router();
router.use(authMiddleware, loadAuthorization, requirePlatformAdmin);
router.use(async (req, res, next) => {
  try {
    const k = `pbx:admin:${req.method === "GET" ? "read" : "write"}:${Math.floor(Date.now() / 60000)}`;
    const n = Number(
      await presenceRedis.eval(
        "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n",
        1,
        k,
      ),
    );
    if (n > (req.method === "GET" ? 120 : 10)) {
      res
        .set("Retry-After", "60")
        .status(429)
        .json({ success: false, message: "Rate limit exceeded" });
      return;
    }
    next();
  } catch {
    res
      .status(503)
      .json({ success: false, message: "Rate limiter unavailable" });
  }
});
const input = z.object({
  name: z.string().trim().min(1).max(100),
  host: z.string().refine(allowedHost),
  port: z.literal(18089),
  username: z.string().trim().min(1).max(100),
  password: z.string().min(1).max(512),
});
router.get("/servers", async (_req, res) =>
  res.json({
    success: true,
    data: await prisma.pbxServer.findMany({
      select: publicServer,
      orderBy: { name: "asc" },
      take: 500,
    }),
  }),
);
router.get("/organizations", async (_req, res) =>
  res.json({
    success: true,
    data: await prisma.organization.findMany({
      select: { id: true, name: true, slug: true },
      orderBy: { name: "asc" },
      take: 500,
    }),
  }),
);
router.post("/servers", async (req, res) => {
  const x = input.parse(req.body);
  const { password, ...data } = x;
  const a = res.locals.authorization;
  const result = await prisma.$transaction(async (tx) => {
    const s = await tx.pbxServer.create({
      data: {
        ...data,
        code: randomUUID(),
        passwordEncrypted: encrypt(password),
      },
      select: publicServer,
    });
    await tx.permissionAuditLog.create({
      data: {
        organizationId: a.organizationId,
        actorUserId: a.userId,
        action: "PBX_SERVER_CREATED",
        targetId: s.id,
      },
    });
    return s;
  });
  res.status(201).json({ success: true, data: result });
});
router.patch("/servers/:id", async (req, res) => {
  const x = z
    .object({
      name: z.string().trim().min(1).max(100),
      password: z.string().min(1).max(512).optional(),
    })
    .parse(req.body);
  const a = res.locals.authorization;
  const result = await prisma.$transaction(async (tx) => {
    const s = await tx.pbxServer.update({
      where: { id: req.params.id },
      data: {
        name: x.name,
        ...(x.password ? { passwordEncrypted: encrypt(x.password) } : {}),
      },
      select: publicServer,
    });
    await tx.permissionAuditLog.create({
      data: {
        organizationId: a.organizationId,
        actorUserId: a.userId,
        action: "PBX_SERVER_UPDATED",
        targetId: s.id,
      },
    });
    return s;
  });
  res.json({ success: true, data: result });
});
router.post("/servers/:id/inventory", async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const live = await inventory(id);
  const mappings = await prisma.pbxTrunk.findMany({
    where: { pbxServerId: id },
    include: { organization: { select: { name: true } } },
  });
  res.json({
    success: true,
    data: live.map((t) => ({
      ...t,
      mapping:
        mappings.find(
          (m) =>
            m.trunkType === t.trunkType &&
            m.externalTrunkId === t.externalTrunkId &&
            m.name === t.name,
        ) ?? null,
    })),
  });
});
router.post("/servers/:id/assign", async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const x = z
    .object({
      organizationId: z.string().uuid(),
      trunkType: z.enum(["SIP", "ANALOG"]),
      externalTrunkId: z.string().regex(/^[1-9]\d{0,49}$/),
    })
    .parse(req.body);
  const live = await inventory(id);
  const t = live.find(
    (t) =>
      t.trunkType === x.trunkType && t.externalTrunkId === x.externalTrunkId,
  );
  if (!t) {
    res.status(409).json({ success: false, message: "Trunk not found" });
    return;
  }
  const a = res.locals.authorization;
  await prisma.$transaction(
    async (tx) => {
      const s = await tx.pbxServer.findUniqueOrThrow({ where: { id } });
      await tx.organization.findUniqueOrThrow({
        where: { id: x.organizationId },
      });
      const old = await tx.pbxTrunk.findFirst({
        where: {
          pbxServerKey: s.code,
          OR: [
            { externalTrunkId: t.externalTrunkId, trunkType: t.trunkType },
            { name: t.name },
          ],
        },
      });
      if (old) {
        if (
          old.trunkType !== t.trunkType ||
          (old.pbxServerId !== null && old.pbxServerId !== id) ||
          old.organizationId !== x.organizationId ||
          old.name !== t.name ||
          old.externalTrunkId !== t.externalTrunkId ||
          !old.enabled
        )
          throw new Error("Conflicting trunk ownership");
        await tx.pbxTrunk.update({
          where: { id: old.id },
          data: { pbxServerId: id },
        });
      } else
        await tx.pbxTrunk.create({
          data: {
            ...t,
            pbxServerId: id,
            pbxServerKey: s.code,
            organizationId: x.organizationId,
          },
        });
      await tx.permissionAuditLog.create({
        data: {
          organizationId: x.organizationId,
          actorUserId: a.userId,
          action: "PBX_TRUNK_ASSIGNED",
          targetId: id,
          details: {
            externalTrunkId: t.externalTrunkId,
            trunkType: t.trunkType,
          },
        },
      });
    },
    { isolationLevel: "Serializable" },
  );
  res.json({ success: true, data: null });
});
router.use(
  (
    err: unknown,
    _req: import("express").Request,
    res: import("express").Response,
    _next: import("express").NextFunction,
  ) => {
    res
      .status(err instanceof z.ZodError ? 400 : 409)
      .json({
        success: false,
        message:
          err instanceof z.ZodError
            ? "Invalid input"
            : "PBX operation failed; verify connection or ownership conflict",
      });
  },
);
export default router;
