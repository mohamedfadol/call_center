import type { Request, Response, NextFunction } from "express";
import { actorOf } from "../../../../src/middleware/tenant";
import { AssignmentService } from "../services/assignment.service";
export class AssignmentController {
  constructor(private readonly service: AssignmentService) {}
  private run =
    (fn: (req: Request, res: Response) => Promise<unknown>) =>
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        res.json({ success: true, data: await fn(req, res) });
      } catch (e) {
        next(e);
      }
    };
  get = this.run((_req, res) =>
    this.service.get(
      actorOf(res.locals),
      res.locals.validated_params.conversationId,
    ),
  );
  history = this.run((_req, res) =>
    this.service.history(
      actorOf(res.locals),
      res.locals.validated_params.conversationId,
    ),
  );

  assign = this.run((_req, res) =>
    this.service.assign(
      actorOf(res.locals),
      res.locals.validated_params.conversationId,
      res.locals.validated_body,
    ),
  );
}
