import { Router } from "express";
import type { Response, NextFunction } from "express";
import { z } from "zod";
import prisma from "../../../shared/prisma";
import { GrandstreamCallService } from "./grandstream-call.service";
import { GrandstreamClient } from "./grandstream.client";
import {
  GrandstreamRecordingService,
  RecordingBusyError,
} from "./grandstream-recording.service";
import type { AuthenticatedRequest } from "../../middleware/auth.middleware";
import { createGrandstreamRoutingRoutes } from "./grandstream-routing.routes";
const client = new GrandstreamClient();
const callService = new GrandstreamCallService(client, prisma);
const recordingService = new GrandstreamRecordingService();

const dialExtensionSchema = z
  .object({
    sourceExtension: z.string().regex(/^\d{2,10}$/),
    destination: z.string().regex(/^\d{2,10}$/),
  })
  .refine((data) => data.sourceExtension !== data.destination, {
    message: "Source and destination must be different.",
    path: ["destination"],
  });

const recordingQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(["PENDING", "AVAILABLE", "MISSING", "FAILED"]).optional(),
});

const idSchema = z.string().uuid();

function recordingAccess(
  request: AuthenticatedRequest,
  response: Response,
  next: NextFunction,
): void {
  if (!request.user?.organizationId) {
    response.status(401).json({ success: false, message: "Unauthorized." });
    return;
  }
  const allowedRoles = (process.env.GRANDSTREAM_RECORDING_ALLOWED_ROLES ?? "")
    .split(",")
    .map((role) => role.trim())
    .filter(Boolean);
  if (!allowedRoles.includes(request.user.role)) {
    response.status(403).json({
      success: false,
      message: "Recording access is not permitted.",
    });
    return;
  }
  next();
}

export function createGrandstreamRoutes(): Router {
  const router = Router();
  router.get("/health", async (_req, res) => {
    try {
      await client.getChallenge();
      return res.json({
        success: true,
        message: "Grandstream API is reachable.",
        data: {
          connected: true,
          challengeReceived: true,
        },
      });
    } catch (error) {
      console.error("Grandstream health error:", error);
      return res.status(503).json({
        success: false,
        message: "Grandstream API is unavailable.",
        code: "GRANDSTREAM_UNAVAILABLE",
      });
    }
  });

  router.use("/routing", createGrandstreamRoutingRoutes());

  router.get("/status", async (_req, res) => {
    try {
      await client.getSession();
      return res.json({
        success: true,
        message: "Grandstream authentication successful.",
        data: {
          connected: true,
          ...client.getSessionStatus(),
        },
      });
    } catch (error) {
      console.error("Grandstream authentication error:", error);
      return res.status(503).json({
        success: false,
        message: "Grandstream authentication failed.",
        code: "GRANDSTREAM_AUTH_FAILED",
      });
    }
  });

  router.get("/extensions", async (_req, res) => {
    try {
      const data = await client.getExtensions();
      return res.json({
        success: true,
        message: "Grandstream extensions retrieved successfully.",
        data,
      });
    } catch (error) {
      console.error("Grandstream extensions error:", error);
      return res.status(503).json({
        success: false,
        message: "Failed to retrieve Grandstream extensions.",
        code: "GRANDSTREAM_EXTENSIONS_FAILED",
      });
    }
  });

  router.post("/calls", async (request, response) => {
    const parsed = dialExtensionSchema.safeParse(request.body);
    if (!parsed.success)
      return response.status(422).json({
        success: false,
        message: "Invalid call request.",
        errors: parsed.error.flatten(),
      });

    try {
      const call = await callService.initiateCall({
        caller: parsed.data.sourceExtension,
        callee: parsed.data.destination,
      });

      return response.status(202).json({
        success: true,
        message: "Call request accepted by Grandstream.",
        data: call,
      });
    } catch (error) {
      console.error("Grandstream call error:", error);
      return response.status(502).json({
        success: false,
        message: "Grandstream could not initiate the call.",
        code: "GRANDSTREAM_CALL_FAILED",
      });
    }
  });

  router.get("/calls", async (request, response) => {
    try {
      const requestedLimit = Number(request.query.limit ?? 50);
      if (
        !Number.isInteger(requestedLimit) ||
        requestedLimit < 1 ||
        requestedLimit > 100
      ) {
        return response.status(422).json({
          success: false,
          message: "Limit must be between 1 and 100.",
        });
      }
      const calls = await callService.getCalls(requestedLimit);
      return response.json({
        success: true,
        message: "Call history retrieved successfully.",
        data: {
          calls,
          total: calls.length,
        },
      });
    } catch (error) {
      console.error("Call history error:", error);
      return response.status(500).json({
        success: false,
        message: "Failed to retrieve call history.",
        code: "PBX_CALL_HISTORY_FAILED",
      });
    }
  });

  router.get(
    "/recordings",
    recordingAccess,
    async (request: AuthenticatedRequest, response) => {
      const parsed = recordingQuerySchema.safeParse(request.query);
      if (!parsed.success)
        return response.status(422).json({
          success: false,
          message: "Invalid recording filters.",
          errors: parsed.error.flatten(),
        });
      try {
        const data = await recordingService.listRecordings(
          request.user!.organizationId,
          parsed.data,
        );
        return response.json({
          success: true,
          message: "Recordings retrieved successfully.",
          data,
        });
      } catch (error) {
        console.error("Recording list error:", error);
        return response.status(500).json({
          success: false,
          message: "Failed to retrieve recordings.",
          code: "PBX_RECORDINGS_FAILED",
        });
      }
    },
  );

  router.get(
    "/recordings/:id",
    recordingAccess,
    async (request: AuthenticatedRequest, response) => {
      const parsed = idSchema.safeParse(request.params.id);
      if (!parsed.success)
        return response.status(422).json({
          success: false,
          message: "Invalid recording ID.",
        });

      try {
        const recording = await recordingService.getRecording(
          request.user!.organizationId,
          parsed.data,
        );
        if (!recording)
          return response.status(404).json({
            success: false,
            message: "Recording not found.",
          });
        return response.json({
          success: true,
          message: "Recording retrieved successfully.",
          data: {
            ...recording,
            fileSizeBytes: recording.fileSizeBytes?.toString() ?? null,
          },
        });
      } catch (error) {
        console.error("Recording details error:", error);
        return response.status(500).json({
          success: false,
          message: "Failed to retrieve recording.",
          code: "PBX_RECORDING_DETAILS_FAILED",
        });
      }
    },
  );

  async function serveWav(
    request: AuthenticatedRequest,
    response: Response,
    download: boolean,
  ) {
    const parsed = idSchema.safeParse(request.params.id);
    if (!parsed.success)
      return response.status(422).json({
        success: false,
        message: "Invalid recording ID.",
      });
    try {
      const result = await recordingService.loadWav(
        request.user!.organizationId,
        parsed.data,
      );
      if (!result)
        return response.status(404).json({
          success: false,
          message: "Recording not found.",
        });
      const { buffer, filename } = result;
      const range = request.headers.range;
      response.setHeader("Content-Type", "audio/wav");
      response.setHeader("X-Content-Type-Options", "nosniff");
      response.setHeader("Cache-Control", "private, no-store");
      response.setHeader("Accept-Ranges", "bytes");
      response.setHeader(
        "Content-Disposition",
        `${download ? "attachment" : "inline"}; filename="${filename}"`,
      );
      if (range && !download) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range);
        if (!match) {
          response.setHeader("Content-Range", `bytes */${buffer.length}`);
          return response.status(416).end();
        }
        let start = match[1] ? Number(match[1]) : 0;
        let end = match[2] ? Number(match[2]) : buffer.length - 1;
        if (!match[1] && match[2]) {
          const suffix = Number(match[2]);
          start = Math.max(0, buffer.length - suffix);
          end = buffer.length - 1;
        }
        if (
          !Number.isSafeInteger(start) ||
          !Number.isSafeInteger(end) ||
          start > end ||
          start >= buffer.length ||
          end < 0
        ) {
          response.setHeader("Content-Range", `bytes */${buffer.length}`);
          return response.status(416).end();
        }
        end = Math.min(end, buffer.length - 1);
        response.setHeader(
          "Content-Range",
          `bytes ${start}-${end}/${buffer.length}`,
        );
        response.setHeader("Content-Length", end - start + 1);
        return response.status(206).end(buffer.subarray(start, end + 1));
      }
      response.setHeader("Content-Length", buffer.length);
      return response.status(200).end(buffer);
    } catch (error) {
      if (error instanceof RecordingBusyError) {
        response.setHeader("Retry-After", "2");
        return response
          .status(429)
          .json({
            success: false,
            message: error.message,
            code: "PBX_RECORDING_BUSY",
          });
      }
      console.error(
        "Grandstream recording retrieval failed:",
        error instanceof Error ? error.message : error,
      );
      return response.status(502).json({
        success: false,
        message: "Unable to retrieve WAV from Grandstream.",
        code: "GRANDSTREAM_RECORDING_FETCH_FAILED",
      });
    }
  }

  router.get(
    "/recordings/:id/stream",
    recordingAccess,
    (request: AuthenticatedRequest, response) => {
      void serveWav(request, response, false);
    },
  );

  router.get(
    "/recordings/:id/download",
    recordingAccess,
    (request: AuthenticatedRequest, response) => {
      void serveWav(request, response, true);
    },
  );

  router.get(
    "/calls/:id/recordings",
    recordingAccess,
    async (request: AuthenticatedRequest, response) => {
      const parsed = idSchema.safeParse(request.params.id);
      if (!parsed.success)
        return response.status(422).json({
          success: false,
          message: "Invalid call ID.",
        });
      try {
        const data = await recordingService.getCallRecordings(
          request.user!.organizationId,
          parsed.data,
        );
        if (!data)
          return response.status(404).json({
            success: false,
            message: "Call not found.",
          });
        return response.json({
          success: true,
          message: "Call recordings retrieved successfully.",
          data,
        });
      } catch (error) {
        console.error("Call recordings error:", error);
        return response.status(500).json({
          success: false,
          message: "Failed to retrieve call recordings.",
          code: "PBX_CALL_RECORDINGS_FAILED",
        });
      }
    },
  );

  router.get("/calls/:id", async (request, response) => {
    try {
      const id = String(request.params.id);
      const call = await callService.getCall(id);
      if (!call)
        return response
          .status(404)
          .json({ success: false, message: "Call not found." });
      return response.json({
        success: true,
        message: "Call retrieved successfully.",
        data: call,
      });
    } catch (error) {
      console.error("Call details error:", error);
      return response.status(500).json({
        success: false,
        message: "Failed to retrieve call details.",
        code: "PBX_CALL_DETAILS_FAILED",
      });
    }
  });
  return router;
}
