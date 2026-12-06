import type { Router } from 'express';
import type {Db,} from './repositories/team.repository';
import {teamRoutes,} from './routes/team.routes';
import {TeamRepository,} from './repositories/team.repository';
import {TeamService,} from './services/team.service';
import {TeamController,} from './controllers/team.controller';

export class TeamModule {
  public readonly repository: TeamRepository;
  public readonly service: TeamService;
  public readonly controller: TeamController;

  constructor(private readonly db: Db) {
    this.repository = new TeamRepository(db);
    this.service = new TeamService(db);
    this.controller = new TeamController(this.service);
  }

  routes(): Router {
    return teamRoutes(this.db);
  }
}

export function createTeamModule(db: Db): Router {
  return new TeamModule(db).routes();
}