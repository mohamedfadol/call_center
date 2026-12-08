import { Router, type RequestHandler } from 'express';
import { loadAuthorization, requirePermission } from '../../rbac/permission.middleware';
import { SipConnectionController } from '../controllers/sip-connection.controller';

export function createSipConnectionRoutes(controller: SipConnectionController, authenticate: RequestHandler): Router {
  const router = Router();
  const inventory: RequestHandler = (_req, res, next) => {
    const permissions = res.locals.authorization.permissions;
    if (!permissions.includes('sip.manage') && !permissions.includes('sip.assign')) {
      res.status(403).json({ success: false, message: 'Insufficient permissions' });
      return;
    }
    next();
  };
  router.get('/connections', authenticate, loadAuthorization, inventory, controller.list);
  router.get('/connections/:id', authenticate, loadAuthorization, inventory, controller.get);
  router.post('/connections', authenticate, loadAuthorization, requirePermission('sip.manage'), controller.create);
  router.patch('/connections/:id', authenticate, loadAuthorization, requirePermission('sip.manage'), controller.update);
  router.delete('/connections/:id', authenticate, loadAuthorization, requirePermission('sip.manage'), controller.remove);
  return router;
}
