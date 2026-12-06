import { Router } from 'express';
import { validate } from '../../../middleware/validated';
import { loadAuthorization, requirePermission } from '../../rbac/permission.middleware';
import { type Authorization } from '../../rbac/permission.service';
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

  router.use(loadAuthorization);
  // Conservative initial policy: only organization-wide viewers may use these routes.
  router.use(requirePermission('conversations.view.organization'));
  router.use((req, res, next) => {
    const auth = res.locals.authorization as Authorization;
    res.locals.auth = { userId: auth.userId, organizationId: auth.organizationId, role: 'AUTHORIZED' };
    next();
  });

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
    requirePermission('conversations.assign'),
    validate(assignSchema, 'body'),
    controller.assign,
  );

  return router;
}