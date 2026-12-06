import { Router } from "express";
import { ChannelCatalogController } from "../controllers/channel-catalog.controller";

export function createChannelCatalogRoutes(
  controller: ChannelCatalogController
): Router {
  const router = Router();

  router.get("/", controller.getCatalog);

  router.get("/:key", controller.getProvider);

  return router;
}