import { Router, type Request, type Response } from "express";
import { AgentPresenceService } from "../services/agent-presence.service";
import type { AgentIdentity } from "../agent-presence.types";
import { emitToOrganization } from "../../../realtime/socket";

export type ResolveAgentIdentity = (request: Request) => AgentIdentity | null;

export function createAgentPresenceRouter(
  resolveIdentity: ResolveAgentIdentity,
  service = new AgentPresenceService(),
): Router {
  const router = Router();
  router.get("/me", async (req: Request, res: Response) => {
    try {
      const identity = resolveIdentity(req);
      if (!identity) {
        res.status(401).json({
          success: false,
          message: "Unauthorized",
        });
        return;
      }
      const data = await service.getSnapshot(identity);
      res.json({ success: true, data });
    } catch (error) {
      console.error("[Agent Presence] GET failed:", error);
      res.status(503).json({
        success: false,
        message: "Presence service unavailable",
      });
    }
  });

  router.patch("/me", async (req: Request, res: Response) => {
    try {
      const identity = resolveIdentity(req);
      if (!identity) {
        res.status(401).json({
          success: false,
          message: "Unauthorized",
        });
        return;
      }

      const body = req.body;
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        res.status(400).json({
          success: false,
          message: "Invalid request body",
        });
        return;
      }

      if (body.reason !== undefined && typeof body.reason !== "string") {
        res.status(422).json({
          success: false,
          message: "Reason must be a string",
        });
        return;
      }

      const data = await service.setAvailability(
        identity,
        body.availability,
        body.reason,
      );

      emitToOrganization(
        identity.organizationId,
        "agent.presence.updated",
        data,
      );
      res.json({
        success: true,
        message: "Availability updated",
        data,
      });
    } catch (error) {
      if (
        error instanceof Error &&
        ["INVALID_AVAILABILITY", "INVALID_REASON"].includes(error.message)
      ) {
        res.status(422).json({
          success: false,
          message: error.message,
        });
        return;
      }

      console.error("[Agent Presence] PATCH failed:", error);
      res.status(503).json({
        success: false,
        message: "Presence service unavailable",
      });
    }
  });

  return router;
}
