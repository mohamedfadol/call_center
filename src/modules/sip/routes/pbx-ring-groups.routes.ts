import { Router, type Request, type Response, type NextFunction } from "express";
import { z } from "zod"; 
import type { PrismaClient } from '../../../../generated/prisma/client';


type Context = {
  organizationId: string;
  userId: string;
  canManage: boolean;
};

type Dependencies = {
  prisma: PrismaClient;
  getContext: (req: Request) => Promise<Context>;
  validateMembers: (
    organizationId: string,
    members: Array<{ userId: string; extension: string }>
  ) => Promise<boolean>;
};

const memberSchema = z.object({
  userId: z.string().min(1),
  extension: z.string().regex(/^[0-9]{2,10}$/)
});

const groupSchema = z.object({
  name: z.string().trim().min(2).max(120),
  extension: z.string().regex(/^[0-9]{2,10}$/),
  ringTimeout: z.number().int().min(5).max(120).default(30),
  enabled: z.boolean().default(true),
  members: z.array(memberSchema).min(1).max(50)
});

const updateSchema = groupSchema.partial();

function uniqueMembers(
  members: Array<{ userId: string; extension: string }>
) {
  const users = new Set(members.map(m => m.userId));
  const extensions = new Set(members.map(m => m.extension));

  return users.size === members.length &&
    extensions.size === members.length;
}

function asyncRoute(
  handler: (req: Request, res: Response) => Promise<void>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(handler(req, res)).catch(next);
  };
}

export function createPbxRingGroupsRouter({
  prisma,
  getContext,
  validateMembers
}: Dependencies) {
  const router = Router();

  async function authorize(req: Request): Promise<Context> {
    const context = await getContext(req);

    if (!context?.organizationId || !context.canManage) {
      const error = new Error("Forbidden");
      Object.assign(error, { status: 403 });
      throw error;
    }

    return context;
  }

  router.get("/", asyncRoute(async (req, res) => {
    const ctx = await authorize(req);

    const groups = await prisma.pbxRingGroup.findMany({
      where: { organizationId: ctx.organizationId },
      include: { members: true },
      orderBy: { createdAt: "desc" }
    });

    res.json({ success: true, data: groups });
  }));

  router.post("/", asyncRoute(async (req, res) => {
    const ctx = await authorize(req);
    const input = groupSchema.parse(req.body);

    if (!uniqueMembers(input.members)) {
      res.status(422).json({
        success: false,
        message: "Duplicate users or extensions"
      });
      return;
    }

    if (input.members.some(m => m.extension === input.extension)) {
      res.status(422).json({
        success: false,
        message: "Group extension cannot be a member extension"
      });
      return;
    }

    if (!(await validateMembers(ctx.organizationId, input.members))) {
      res.status(422).json({
        success: false,
        message: "One or more members are invalid"
      });
      return;
    }

    const existing = await prisma.pbxRingGroup.findUnique({
      where: {
        organizationId_extension: {
          organizationId: ctx.organizationId,
          extension: input.extension
        }
      }
    });

    if (existing) {
      res.status(409).json({
        success: false,
        message: "Ring group extension already exists"
      });
      return;
    }

    const group = await prisma.pbxRingGroup.create({
      data: {
        organizationId: ctx.organizationId,
        name: input.name,
        extension: input.extension,
        strategy: "ring_all",
        ringTimeout: input.ringTimeout,
        enabled: input.enabled,
        pbxConfigured: false,
        members: {
          create: input.members.map(member => ({
            userId: member.userId,
            extension: member.extension
          }))
        }
      },
      include: { members: true }
    });

    res.status(201).json({
      success: true,
      message: "Ring group saved. Configure it in Grandstream.",
      data: group
    });
  }));

  router.put("/:id", asyncRoute(async (req, res) => {
    const ctx = await authorize(req);
    const input = updateSchema.parse(req.body);

    const existing = await prisma.pbxRingGroup.findFirst({
      where: {
        id: String(req.params.id),
        organizationId: ctx.organizationId
      },
      include: { members: true }
    });

    if (!existing) {
      res.status(404).json({
        success: false,
        message: "Ring group not found"
      });
      return;
    }

    if (input.members) {
      if (!uniqueMembers(input.members)) {
        res.status(422).json({
          success: false,
          message: "Duplicate users or extensions"
        });
        return;
      }

      if (!(await validateMembers(ctx.organizationId, input.members))) {
        res.status(422).json({
          success: false,
          message: "Invalid members"
        });
        return;
      }
    }

    const finalExtension = input.extension ?? existing.extension;
    const finalMembers = input.members ?? existing.members;

    if (finalMembers.some(m => m.extension === finalExtension)) {
      res.status(422).json({
        success: false,
        message: "Group extension cannot be a member extension"
      });
      return;
    }

    const updated = await prisma.$transaction(async tx => {
      if (input.members) {
        await tx.pbxRingGroupMember.deleteMany({
          where: { ringGroupId: existing.id }
        });
      }

      return tx.pbxRingGroup.update({
        where: { id: existing.id },
        data: {
          ...(input.name !== undefined && { name: input.name }),
          ...(input.extension !== undefined && {
            extension: input.extension
          }),
          ...(input.ringTimeout !== undefined && {
            ringTimeout: input.ringTimeout
          }),
          ...(input.enabled !== undefined && {
            enabled: input.enabled
          }),
          pbxConfigured: false,
          ...(input.members && {
            members: {
              create: input.members.map(m => ({
                userId: m.userId,
                extension: m.extension
              }))
            }
          })
        },
        include: { members: true }
      });
    });

    res.json({
      success: true,
      message: "Saved. Recheck Grandstream configuration.",
      data: updated
    });
  }));

  router.patch("/:id/pbx-confirmed", asyncRoute(async (req, res) => {
    const ctx = await authorize(req);

    const existing = await prisma.pbxRingGroup.findFirst({
      where: {
        id: String(req.params.id),
        organizationId: ctx.organizationId
      }
    });

    if (!existing) {
      res.status(404).json({
        success: false,
        message: "Ring group not found"
      });
      return;
    }

    const group = await prisma.pbxRingGroup.update({
      where: { id: existing.id },
      data: { pbxConfigured: true }
    });

    res.json({
      success: true,
      message: "PBX configuration manually confirmed",
      data: group
    });
  }));

  router.delete("/:id", asyncRoute(async (req, res) => {
    const ctx = await authorize(req);

    const existing = await prisma.pbxRingGroup.findFirst({
      where: {
        id: String(req.params.id),
        organizationId: ctx.organizationId
      }
    });

    if (!existing) {
      res.status(404).json({
        success: false,
        message: "Ring group not found"
      });
      return;
    }

    await prisma.pbxRingGroup.delete({
      where: { id: existing.id }
    });

    res.json({
      success: true,
      message: "Deleted from Bevatel. Remove it from Grandstream separately."
    });
  }));

  return router;
}
