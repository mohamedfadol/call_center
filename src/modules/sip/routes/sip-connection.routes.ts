import { Router, type RequestHandler } from 'express';
import type { AuthenticatedRequest } from '../../../middleware/auth.middleware';
import { SipConnectionController } from '../controllers/sip-connection.controller';

export function createSipConnectionRoutes(controller:SipConnectionController, authenticate:RequestHandler):Router {
  const router = Router();
  router.use(authenticate);
  router.get('/connections',controller.list);
  const manage: RequestHandler = (req, res, next) => {
    if (!['ADMIN', 'SUPER_ADMIN'].includes((req as AuthenticatedRequest).user?.role ?? '')) { res.status(403).json({ success: false, message: 'Insufficient permissions' }); return; }
    next();
  };
  router.post('/connections',manage,controller.create);
  router.get('/connections/:id',controller.get);
  router.patch('/connections/:id',manage,controller.update);
  router.delete('/connections/:id',manage,controller.remove);
  return router;
}
