import { Router } from 'express';
import { validate } from '../../../middleware/validated';
import { requireManager } from '../../../../src/middleware/tenant';
import {assignmentParams,assignSchema} from '../dto/assignment.dto';
import { AssignmentController } from '../controllers/assignment.controller';
import { AssignmentService } from '../services/assignment.service';
import type { Db } from '../../teams/repositories/team.repository';

export function assignmentRoutes(
  db: Db,
  publish?: (
    org: string,
    id: string,
    data: unknown,
  ) => void,
) {
  const router = Router();
  const controller = new AssignmentController(new AssignmentService(db, publish),);

  router.use((request, _response, next) => {
    const user = (request as typeof request & {
      user?: {
        id?: string;
        organizationId?: string;
        role?: string;
      };
    }).user;

    console.log('[Assignment Debug]', {
      method: request.method,
      path: request.originalUrl,
      userId: user?.id,
      organizationId: user?.organizationId,
      role: user?.role,
    });

    next();
  });

  router.use(requireManager);

  router.get(
    '/:conversationId/assignment',
    validate(assignmentParams, 'params'),
    controller.get,
  );

  router.get(
    '/:conversationId/assignment-history',
    validate(assignmentParams, 'params'),
    controller.history,
  );

  router.post(
    '/:conversationId/assignment',
    validate(assignmentParams, 'params'),
    validate(assignSchema, 'body'),
    controller.assign,
  );

  return router;
}