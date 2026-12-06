
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from 'express';

import { z } from 'zod';
import type { PrismaClient } from '../../../../generated/prisma/client';
import type { AuthenticatedRequest } from '../../../middleware/auth.middleware';

const lookupSchema = z.object({
  connectionId: z.string().uuid(),
  extension: z.string().regex(/^\d{2,10}$/),
  caller: z.string().max(64).default(''),
  ringGroupName: z.string().max(120).default(''),
});

function isPrivateCaller(value: string): boolean {
  return (!value.trim() || /^(anonymous|unknown|unknown caller|restricted|private caller)$/i.test(value.trim(),));
}

export function createPbxIncomingCallsRouter(
  prisma: PrismaClient,
): Router {
  const router = Router();
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    next();
  });

  router.get(
    '/lookup',
    async (
      req: Request,
      res: Response,
      next: NextFunction,
    ) => {
      try {
        const actor = (req as AuthenticatedRequest).user;
        if (!actor?.id || !actor.organizationId) {
          res.status(401).json({
            success: false,
            message: 'Unauthorized',
            more_info: null,
            data: null,
          });
          return;
        }

        const parsed = lookupSchema.safeParse(req.query);
        if (!parsed.success) {
          res.status(422).json({
            success: false,
            message: 'Invalid lookup parameters',
            more_info: parsed.error.flatten(),
            data: null,
          });
          return;
        }

        const {
          connectionId,
          extension,
          caller,
          ringGroupName,
        } = parsed.data;

        const assignment =
          await prisma.sipAgentExtension.findFirst({
            where: {
              organizationId: actor.organizationId,
              userId: actor.id,
              sipConnectionId: connectionId,
              extension,
              enabled: true,
              user: {
                is: {
                  organizationId: actor.organizationId,
                  status: 'ACTIVE',
                },
              },
              sipConnection: {
                is: {
                  organizationId: actor.organizationId,
                },
              },
            },
            select: {
              id: true,
            },
          });

        if (!assignment) {
          res.status(403).json({
            success: false,
            message: 'SIP extension is not assigned',
            more_info: null,
            data: null,
          });
          return;
        }

        const privateCaller = isPrivateCaller(caller);
        const normalizedCaller = caller.replace(
          /[^\d+]/g,
          '',
        );

        const contact =
          !privateCaller && normalizedCaller
            ? await prisma.contact.findFirst({
                where: {
                  organizationId: actor.organizationId,
                  phone: normalizedCaller,
                },
                select: {
                  id: true,
                  displayName: true,
                  phone: true,
                },
              })
            : null;

            const debugGroups = await prisma.pbxRingGroup.findMany({
                where: {
                    organizationId: actor.organizationId,
                },
                select: {
                    id: true,
                    name: true,
                    extension: true,
                    enabled: true,
                    members: {
                    select: {
                        userId: true,
                        extension: true,
                    },
                    },
                },
                });

                // console.log('[PBX Ring Group Lookup Debug]', {
                // organizationId: actor.organizationId,
                // userId: actor.id,
                // agentExtension: extension,
                // requestedRingGroupName: ringGroupName,
                // groups: debugGroups,
                // });

        const ringGroup = ringGroupName
          ? await prisma.pbxRingGroup.findFirst({
              where: {
                organizationId: actor.organizationId,
                name: ringGroupName,
                enabled: true,
                members: {
                  some: {
                    userId: actor.id,
                    extension,
                    enabled: true,
                  },
                },
              },
              select: {
                id: true,
                name: true,
                extension: true,
              },
            })
          : null;

        res.status(200).json({
          success: true,
          message: 'Incoming call details loaded',
          more_info: null,
          data: {
            caller: {
              number: privateCaller
                ? 'Private caller'
                : caller,
              name: contact?.displayName ?? null,
              contactId: contact?.id ?? null,
            },
            ringGroup,
          },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}
