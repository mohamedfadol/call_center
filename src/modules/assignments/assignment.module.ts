
import type { Router } from 'express';
import type {Db,} from '../teams/repositories/team.repository';
import {assignmentRoutes,} from './routes/assignment.routes';
import {AssignmentRepository,} from './repositories/assignment.repository';
import {AssignmentService,} from './services/assignment.service';
import {AssignmentController,} from './controllers/assignment.controller';
 
export type AssignmentPublisher = (
  organizationId: string,
  conversationId: string,
  data: unknown,
) => void;

export class AssignmentModule {
  public readonly repository: AssignmentRepository;
  public readonly service: AssignmentService;
  public readonly controller: AssignmentController;

  constructor(
    private readonly db: Db,
    private readonly publish?: AssignmentPublisher,
  ) {
    this.repository = new AssignmentRepository(db);
    this.service = new AssignmentService(db,publish,);
    this.controller = new AssignmentController(this.service,);
  }

  routes(): Router {
    return assignmentRoutes(
      this.db,
      this.publish,
    );
  }
} 
 
export function createAssignmentModule(
  db: Db,
  publish?: AssignmentPublisher,
): Router {
  return new AssignmentModule(db,publish,).routes();
}
