import { assignmentMonitorRouter } from "./assignment-monitor.routes";
import { assignmentEngineSettingsRouter } from "./assignment-engine-settings.routes";
import { assignmentEngineRouter } from "./contact-assignment-engine.routes";
import { assignmentRulesRouter } from "./contact-assignment-rules.routes";
import { crmSettingsRouter } from "./crm-settings.routes";
import { contactOwnershipRouter } from "./contact-ownership.routes";
import { contactCustomFieldsRouter } from "./contact-custom-fields.routes";
import { Router } from "express";
import { authMiddleware } from "../../../middleware/auth.middleware";
import { ContactController } from "../controllers/contact.controller";
import type { ContactIdentityController } from "../controllers/contact-identity.controller";

import {
  loadAuthorization,
  requirePermission,
} from "../../rbac/permission.middleware";
import { redis } from "../../../../shared/redis";
import { contactCrmRouter } from "./contact-crm.routes";
import { contactSegmentsRouter } from "./contact-segments.routes";
import { contactProductivityRouter } from "./contact-productivity.routes";

import { contactEngagementRouter } from "./contact-engagement.routes";

import { contactActionsRouter } from "./contact-actions.routes";

import { contactAutomationRouter } from "./contact-automation.routes";
import { contactMergeRouter } from "./contact-merge.routes";

export function createContactRouter(
  contactController: ContactController,
  identityController: ContactIdentityController,
): Router {
  const router = Router();
  router.get("/health", (_request, response) => {
    response.status(200).json({
      success: true,
      service: "contacts",
    });
  });

  router.use(authMiddleware, loadAuthorization);
  router.use(async (_req, res, next) => {
    try {
      const a = res.locals.authorization;
      const n = Number(
        await redis.eval(
          "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n",
          1,
          `bevatel:contacts:${a.organizationId}:${a.userId}`,
        ),
      );
      if (n > 120) {
        res
          .set("Retry-After", "60")
          .status(429)
          .json({ success: false, message: "Too many requests" });
        return;
      }
      next();
    } catch (e) {
      next(e);
    }
  });
  router.use(assignmentMonitorRouter);
  router.use(assignmentRulesRouter);
  router.use(assignmentEngineSettingsRouter);
  router.use(assignmentEngineRouter);
  router.use(crmSettingsRouter);
  router.use(contactOwnershipRouter);
  router.use(contactCustomFieldsRouter);
  router.use(contactAutomationRouter);
  router.use(contactMergeRouter);
  router.use(contactActionsRouter);
  router.use(contactEngagementRouter);
  router.use(contactSegmentsRouter);
  router.use(contactProductivityRouter);
  router.use(contactCrmRouter);
  router.get("/", requirePermission("contacts.view"), contactController.index);
  router.post(
    "/",
    requirePermission("contacts.create"),
    contactController.create,
  );
  router.post(
    "/:id/identities",
    requirePermission("contacts.update"),
    identityController.create,
  );
  router.get(
    "/:id",
    requirePermission("contacts.view"),
    contactController.show,
  );
  return router;
}
