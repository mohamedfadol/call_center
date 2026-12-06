
import type {
  Express,
  RequestHandler,
} from 'express';

import prisma from '../../shared/prisma';
import { createTeamModule } from './teams/team.module';
import {
  createAssignmentModule,
  type AssignmentPublisher,
} from './assignments/assignment.module';

import {
  createGrandstreamModule,
  startGrandstreamEvents,
} from './grandstream/grandstream.module';

import { createChannelCatalogModule } from "./channel-catalog/channel-catalog.module";
import { createSipModule } from "./sip/sip.module";

export function registerSupportModules(
  app: Express,
  authMiddleware: RequestHandler,
  publish?: AssignmentPublisher,
): void {
 
  app.use(
    '/api/teams',
    authMiddleware,
    createTeamModule(prisma),
  );
 
  app.use(
    '/api/conversations',
    authMiddleware,
    createAssignmentModule(prisma, publish),
  );
 
  app.use(
    '/api/grandstream',
    authMiddleware,
    createGrandstreamModule(),
  );

  app.use(
    "/api/channel-catalog",
    createChannelCatalogModule(prisma)
  );

  app.use(
    "/api/sip",
    createSipModule(prisma, authMiddleware)
  );

  // Start Grandstream real-time WebSocket listener
  startGrandstreamEvents();
}
