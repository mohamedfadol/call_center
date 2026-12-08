import { Router } from 'express';
import { loadAuthorization, requirePermission } from '../../rbac/permission.middleware';
import type { PrismaClient } from '../../../../generated/prisma/client';
import {encryptSipAgentSecret,decryptSipAgentSecret,} from '../services/sip-agent-crypto';
import type {AuthenticatedRequest,} from '../../../middleware/auth.middleware';

 
function fail(res: any, status: number, message: string) {
  return res.status(status).json({
    success: false,
    message,
    more_info: null,
    data: null,
  });
}

export function createSipAgentRoutes(prisma: PrismaClient,): Router {
  const router = Router();
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  router.get('/me', loadAuthorization, requirePermission('sip.view.own'), async (req, res, next) => {
    try {
      const user = (req as AuthenticatedRequest).user;
      if (!user) {
        fail(res, 401, 'Unauthorized');
        return;
      }

      const connectionId = req.query.connectionId;
      if (connectionId !== undefined && (typeof connectionId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(connectionId))) {
        fail(res, 400, 'Invalid connection ID');
        return;
      }

      const assignment = await prisma.sipAgentExtension.findFirst({
        where: {
          organizationId: user.organizationId,
          userId: user.id,
          ...(connectionId === undefined ? {} : { sipConnectionId: connectionId }),
          enabled: true,
          user: {
            is: {
              organizationId: user.organizationId,
              status: 'ACTIVE',
            },
          },
          sipConnection: {
            is: {
              organizationId: user.organizationId,
            }
          },
        },
        include: {
          sipConnection: {
            select: {
              id: true,
              name: true,
              sipDomain: true,
              websocketUrl: true,
            },
          },
        },
      });

      if (!assignment) {
        fail(res, 403, 'No active SIP extension assigned');
        return;
      }

      res.json({
        success: true,
        message: 'SIP configuration loaded',
        more_info: null,
        data: {
          connectionId: assignment.sipConnection.id,
          name: assignment.sipConnection.name,
          sipDomain: assignment.sipConnection.sipDomain,
          websocketUrl: assignment.sipConnection.websocketUrl,
          extension: assignment.extension,
          authUsername: assignment.authUsername,
          authorizationPassword: decryptSipAgentSecret(
            assignment.passwordEncrypted,
          ),
        },
      });
    } catch (error) {
      next(error);
    }
  });

  // Administrative inventory: never return encrypted or plaintext credentials.
  router.get('/management', loadAuthorization, (req, res, next) => {
    const permissions = res.locals.authorization.permissions;
    if (!permissions.includes('sip.manage') && !permissions.includes('sip.assign')) { fail(res, 403, 'Insufficient permissions'); return; }
    next();
  }, async (req, res, next) => {
    try {
      const actor = (req as AuthenticatedRequest).user;
      if (!actor) { fail(res, 403, 'Insufficient permissions'); return; }
      const organizationId = actor.organizationId;
      const [users, assignments] = await Promise.all([
        prisma.user.findMany({ where: { organizationId }, select: { id: true, name: true, email: true, status: true, role: true }, orderBy: { name: 'asc' } }),
        prisma.sipAgentExtension.findMany({ where: { organizationId, user: { is: { organizationId } }, sipConnection: { is: { organizationId } } }, select: { id: true, userId: true, sipConnectionId: true, extension: true, authUsername: true, enabled: true }, orderBy: { extension: 'asc' } }),
      ]);
      res.json({ success: true, data: { users, assignments } });
    } catch (error) { next(error); }
  });

  router.patch('/assignments/:id', loadAuthorization, requirePermission('sip.assign'), async (req, res, next) => {
    try {
      const actor = (req as AuthenticatedRequest).user;
      if (!actor) { fail(res, 403, 'Insufficient permissions'); return; }
      if (typeof req.body?.enabled !== 'boolean') { fail(res, 422, 'enabled must be boolean'); return; }
      const result = await prisma.sipAgentExtension.updateMany({ where: { id: String(req.params.id), organizationId: actor.organizationId, user: { is: { organizationId: actor.organizationId, ...(req.body.enabled ? { status: 'ACTIVE' as const } : {}) } }, sipConnection: { is: { organizationId: actor.organizationId } } }, data: { enabled: req.body.enabled } });
      if (!result.count) { fail(res, 404, 'Assignment or active user not found'); return; }
      res.json({ success: true, data: { updated: true } });
    } catch (error) { next(error); }
  });

  router.delete('/assignments/:id', loadAuthorization, requirePermission('sip.assign'), async (req, res, next) => {
    try {
      const actor = (req as AuthenticatedRequest).user;
      if (!actor) { fail(res, 403, 'Insufficient permissions'); return; }
      const result = await prisma.sipAgentExtension.deleteMany({ where: { id: String(req.params.id), organizationId: actor.organizationId, user: { is: { organizationId: actor.organizationId } }, sipConnection: { is: { organizationId: actor.organizationId } } } });
      if (!result.count) { fail(res, 404, 'Assignment not found'); return; }
      res.json({ success: true, data: { deleted: true } });
    } catch (error) { next(error); }
  });

  router.post('/assign', loadAuthorization, requirePermission('sip.assign'), async (req, res, next) => {
    try {
      const actor = (req as AuthenticatedRequest).user;
      if (!actor) {
        fail(res, 401, 'Unauthorized');
        return;
      }


      const {userId,sipConnectionId,extension,authUsername,sipPassword} = req.body ?? {};
      const fields = [userId,sipConnectionId,extension,authUsername,sipPassword];
      if (!fields.every(value => typeof value === 'string' && value.trim().length > 0)) {
        fail(res, 422, 'All SIP assignment fields are required');
        return;
      }

      if (!/^[0-9a-f-]{36}$/i.test(userId) || !/^[0-9a-f-]{36}$/i.test(sipConnectionId) || extension.length > 50 ||  authUsername.length > 100 || sipPassword.length > 512) {
        fail(res, 422, 'Invalid SIP assignment data');
        return;
      }

      const [employee, connection] = await Promise.all([
        prisma.user.findFirst({
          where: {
            id: userId,
            organizationId: actor.organizationId,
            status: 'ACTIVE',
          },
          select: { id: true },
        }),
        prisma.sipConnection.findFirst({
          where: {
            id: sipConnectionId,
            organizationId: actor.organizationId,
          },
          select: { id: true },
        }),
      ]);

      if (!employee || !connection) {
        fail(res, 404, 'Employee or PBX connection not found');
        return;
      }

      const encrypted = encryptSipAgentSecret(sipPassword);
      const record = await prisma.sipAgentExtension.upsert({
        where: {
          organizationId_userId: {
            organizationId: actor.organizationId,
            userId,
          },
        },
        create: {
          organizationId: actor.organizationId,
          userId,
          sipConnectionId,
          extension,
          authUsername,
          passwordEncrypted: encrypted,
          enabled: true,
        },
        update: {
          sipConnectionId,
          extension,
          authUsername,
          passwordEncrypted: encrypted,
          enabled: true,
        },
        select: {
          id: true,
          userId: true,
          sipConnectionId: true,
          extension: true,
          authUsername: true,
          enabled: true,
        },
      });

      res.json({
        success: true,
        message: 'SIP extension assigned successfully',
        more_info: null,
        data: record,
      });
    } catch (error: any) {
      if (error?.code === 'P2002') {
        fail(res, 409, 'SIP extension already assigned');
        return;
      }

      next(error);
    }
  });

  return router;
}
