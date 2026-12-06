
import type { PrismaClient } from '../../../generated/prisma/client';
import type { RequestHandler, Router } from 'express';
import { Router as createRouter } from 'express';

import { SipConnectionRepository } from './repositories/sip-connection.repository';
import { SipConnectionService } from './services/sip-connection.service';
import { SipConnectionController } from './controllers/sip-connection.controller';
import { createSipConnectionRoutes } from './routes/sip-connection.routes';
import { createSipAgentRoutes } from './routes/sip-agent.routes';

export function createSipModule(
  prisma: PrismaClient,
  authenticate: RequestHandler,
): Router {
  const router = createRouter();

  const repository = new SipConnectionRepository(prisma);
  const service = new SipConnectionService(repository);
  const controller = new SipConnectionController(service);
 
  router.use(createSipConnectionRoutes(controller, authenticate),);
 
  router.use(
    '/agent',
    authenticate,
    createSipAgentRoutes(prisma),
  );

  return router;
}
