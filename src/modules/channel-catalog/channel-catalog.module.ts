import type { Router } from "express";
import type { PrismaClient } from "../../../generated/prisma/client";

import { ChannelCatalogRepository } from "./repositories/channel-catalog.repository";
import { ChannelCatalogService } from "./services/channel-catalog.service";
import { ChannelCatalogController } from "./controllers/channel-catalog.controller";
import { createChannelCatalogRoutes } from "./routes/channel-catalog.routes";

export function createChannelCatalogModule(
  prisma: PrismaClient
): Router {
  const repository = new ChannelCatalogRepository(prisma);
  const service = new ChannelCatalogService(repository);
  const controller = new ChannelCatalogController(service);
  return createChannelCatalogRoutes(controller);
}