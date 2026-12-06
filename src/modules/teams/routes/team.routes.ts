import { Router } from 'express';
import { validate } from '../../../../src/middleware/validated';
import { requireManager } from '../../../../src/middleware/tenant';
import { createTeamSchema, updateTeamSchema, statusSchema, addMemberSchema, teamIdParams, memberParams } from '../dto/team.dto';
import { TeamController } from '../controllers/team.controller';
import { TeamService } from '../services/team.service';
import type { Db } from '../repositories/team.repository';
export function teamRoutes(db: Db) {
  const router = Router();
  const c = new TeamController(new TeamService(db));
  router.use(requireManager);
  router.get('/', c.list);
  router.post('/', validate(createTeamSchema), c.create);
  router.get('/:id', validate(teamIdParams, 'params'), c.get);
  router.patch('/:id', validate(teamIdParams, 'params'), validate(updateTeamSchema), c.update);
  router.patch('/:id/status', validate(teamIdParams, 'params'), validate(statusSchema), c.status);
  router.post('/:id/members', validate(teamIdParams, 'params'), validate(addMemberSchema), c.addMember);
  router.delete('/:id/members/:userId', validate(memberParams, 'params'), c.removeMember);
  router.get('/:id/agents', validate(teamIdParams, 'params'),c.listAgents);

  return router;
}
