import {
  Router,
} from 'express';

import {
  authMiddleware,
  type AuthRequest,
} from '../../../shared/auth';

import {getDashboardOverview,} from './dashboard.service';
import { loadAuthorization, requirePermission } from '../../modules/rbac/permission.middleware';
import type { Authorization } from '../../modules/rbac/permission.service';
const router = Router();
router.get('/overview',
  authMiddleware,
  loadAuthorization,
  requirePermission('dashboard.view'),
  requirePermission('conversations.view.organization'),
  requirePermission('users.view'),
  async (request: AuthRequest, response) => {
    try {
      if (!request.user) {
        return response
          .status(401)
          .json({
            success: false,
            message: 'Unauthorized',
          });
      }

      const authorization = response.locals.authorization as Authorization;
      if (authorization.userId !== request.user.id ||
          authorization.organizationId !== request.user.organizationId) {
        return response.status(403).json({ success: false, code: 'TENANT_MISMATCH' });
      }
      response.set('Cache-Control', 'private, no-store');
      const overview = await getDashboardOverview(authorization.organizationId);
      return response
        .status(200)
        .json({
          success: true,
          data: overview,
        });
    } catch (error) {
      console.error('Dashboard overview error:',error,);
      return response
        .status(500)
        .json({
          success: false,
          message: 'Unable to load dashboard',
        });
    }
  },
);

export default router;