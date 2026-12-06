
import {
  Router,
  type Response,
  type NextFunction,
} from 'express';

import {
  authMiddleware,
  type AuthRequest,
} from '../../../shared/auth';

import {
  notificationService,
} from './notification.service';

const router = Router();

router.use(authMiddleware);

function requireUser(
  request: AuthRequest,
  response: Response,
) {
  if (!request.user) {
    response.status(401).json({
      success: false,
      message: 'Authentication is required.',
      code: 'UNAUTHORIZED',
    });
    return null;
  }

  return request.user;
}

router.get(
  '/',
  async (
    req: AuthRequest,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const user = requireUser(req, res);
      if (!user) return;

      const page = Math.max(
        1,
        Number(req.query.page) || 1,
      );

      const limit = Math.min(
        100,
        Math.max(1, Number(req.query.limit) || 20),
      );

      const unreadOnly =
        req.query.unreadOnly === 'true';

      const data = await notificationService.list(
        user.organizationId,
        user.id,
        { page, limit, unreadOnly },
      );

      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  '/unread-count',
  async (
    req: AuthRequest,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const user = requireUser(req, res);
      if (!user) return;

      const data = await notificationService.unreadCount(
        user.organizationId,
        user.id,
      );

      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  '/read-all',
  async (
    req: AuthRequest,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const user = requireUser(req, res);
      if (!user) return;

      const data = await notificationService.markAllRead(
        user.organizationId,
        user.id,
      );

      res.json({
        success: true,
        message: 'All notifications marked as read.',
        data,
      });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  '/:notificationId/read',
  async (
    req: AuthRequest,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const user = requireUser(req, res);
      if (!user) return;

      const notificationId = String(
        req.params.notificationId,
      );

      const data = await notificationService.markRead(
        user.organizationId,
        user.id,
        notificationId,
      );

      res.json({
        success: true,
        message: 'Notification marked as read.',
        data,
      });
    } catch (error) {
      next(error);
    }
  },
);

export default router;
