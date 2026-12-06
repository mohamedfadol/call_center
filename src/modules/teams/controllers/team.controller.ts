
import type { Request, Response, NextFunction } from 'express';
import { actorOf } from '../../../../src/middleware/tenant';
import { TeamService } from '../services/team.service';

export class TeamController {

  constructor(private readonly service: TeamService) {}

  private run = (
    fn: (req: Request, res: Response) => Promise<unknown>
  ) => async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    try {
      const data = await fn(req, res);

      res.json({
        success: true,
        data,
      });
    } catch (e) {
      next(e);
    }
  };

  list = this.run(
    (_req, res) =>
      this.service.list(
        actorOf(res.locals).organizationId
      )
  );

  listAgents = this.run(
    (_req, res) =>
      this.service.listAgents(
        actorOf(res.locals).organizationId,
        res.locals.validated_params.id
      )
  );

  get = this.run(
    (_req, res) =>
      this.service.get(
        actorOf(res.locals).organizationId,
        res.locals.validated_params.id
      )
  );

  create = this.run(
    (_req, res) =>
      this.service.create(
        actorOf(res.locals).organizationId,
        res.locals.validated_body
      )
  );

  update = this.run(
    (_req, res) =>
      this.service.update(
        actorOf(res.locals).organizationId,
        res.locals.validated_params.id,
        res.locals.validated_body
      )
  );

  status = this.run(
    (_req, res) =>
      this.service.update(
        actorOf(res.locals).organizationId,
        res.locals.validated_params.id,
        res.locals.validated_body
      )
  );

  addMember = this.run(
    (_req, res) =>
      this.service.addMember(
        actorOf(res.locals).organizationId,
        res.locals.validated_params.id,
        res.locals.validated_body.userId
      )
  );

  removeMember = this.run(
    (_req, res) =>
      this.service.removeMember(
        actorOf(res.locals).organizationId,
        res.locals.validated_params.id,
        res.locals.validated_params.userId
      )
  );
}
