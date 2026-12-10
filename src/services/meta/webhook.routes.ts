import "dotenv/config";

import crypto from "node:crypto";
import express, { Router, type Request, type Response } from "express";

import { prisma } from "../../../shared/prisma";
import { metaWebhookQueue } from "./meta.queue";

const router = Router();

type SignatureSecret = {
  name: string;
  value: string;
};

type MetaWebhookPayload = {
  object?: string;
  entry?: unknown[];
  [key: string]: unknown;
};

function getSignatureSecrets(): SignatureSecret[] {
  const secrets: SignatureSecret[] = [];
  const metaSecret = process.env.META_APP_SECRET?.trim();
  const instagramSecret = process.env.INSTAGRAM_APP_SECRET?.trim();
  if (metaSecret) {
    secrets.push({
      name: "META_APP_SECRET",
      value: metaSecret,
    });
  }

  if (instagramSecret && instagramSecret !== metaSecret) {
    secrets.push({
      name: "INSTAGRAM_APP_SECRET",
      value: instagramSecret,
    });
  }

  return secrets;
}

function signatureMatches(
  rawBody: Buffer,
  signature: string,
  secret: string,
): boolean {
  const expected =
    "sha256=" +
    crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const receivedBuffer = Buffer.from(signature, "utf8");
  const expectedBuffer = Buffer.from(expected, "utf8");
  if (receivedBuffer.length !== expectedBuffer.length) {
    return false;
  }
  return crypto.timingSafeEqual(receivedBuffer, expectedBuffer);
}

function verifySignature(
  rawBody: Buffer,
  signature: string | undefined,
): boolean {
  if (!signature || !/^sha256=[a-f0-9]{64}$/i.test(signature)) {
    console.warn("[Meta Webhook] Invalid signature format");
    return false;
  }

  const secrets = getSignatureSecrets();
  if (secrets.length === 0) {
    console.error("[Meta Webhook] No app secrets configured");
    return false;
  }

  return secrets.some((secret) =>
    signatureMatches(rawBody, signature, secret.value),
  );
}

function getRawBody(request: Request): Buffer | null {
  if (Buffer.isBuffer(request.body)) {
    return request.body;
  }

  return null;
}

function extractExternalEventId(rawBody: Buffer): string {
  const digest = crypto.createHash("sha256").update(rawBody).digest("hex");

  return `payload:${digest}`;
}

function isMetaWebhookPayload(value: unknown): value is MetaWebhookPayload {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }

  const payload = value as Record<string, unknown>;
  return typeof payload.object === "string" && Array.isArray(payload.entry);
}

function getSignatureHeader(request: Request): string | undefined {
  const header = request.headers["x-hub-signature-256"];
  return Array.isArray(header) ? header[0] : header;
}

router.get("/", (request: Request, response: Response) => {
  const mode = String(request.query["hub.mode"] ?? "");
  const token = String(request.query["hub.verify_token"] ?? "");
  const challenge = String(request.query["hub.challenge"] ?? "");
  const expectedToken = process.env.META_VERIFY_TOKEN;
  if (
    expectedToken &&
    mode === "subscribe" &&
    token === expectedToken &&
    challenge
  ) {
    console.log("[Meta Webhook] Subscription verified");
    return response.status(200).type("text/plain").send(challenge);
  }
  console.warn("[Meta Webhook] Verification failed");
  return response.sendStatus(403);
});

router.post(
  "/",
  express.raw({
    type: "application/json",
    limit: "5mb",
  }),
  async (request: Request, response: Response) => {
    try {
      const rawBody = getRawBody(request);
      if (!rawBody) {
        return response.status(400).json({
          success: false,
          message:
            "Raw webhook body unavailable. Check Express middleware order.",
        });
      }

      const signature = getSignatureHeader(request);
      if (!verifySignature(rawBody, signature)) {
        return response.status(403).json({
          success: false,
          message: "Invalid webhook signature",
        });
      }

      let parsed: unknown;

      try {
        parsed = JSON.parse(rawBody.toString("utf8"));
      } catch {
        return response.status(400).json({
          success: false,
          message: "Invalid webhook JSON",
        });
      }

      if (!isMetaWebhookPayload(parsed)) {
        return response.status(400).json({
          success: false,
          message: "Invalid Meta webhook payload",
        });
      }

      const externalEventId = extractExternalEventId(rawBody);
      let receipt = await prisma.webhookReceipt.findFirst({
        where: {
          source: "META",
          externalEventId,
        },
      });

      if (!receipt) {
        try {
          receipt = await prisma.webhookReceipt.create({
            data: {
              source: "META",
              externalEventId,
              payload: parsed as any,
            },
          });
        } catch (error) {
          if (
            typeof error === "object" &&
            error !== null &&
            "code" in error &&
            error.code === "P2002"
          ) {
            receipt = await prisma.webhookReceipt.findFirst({
              where: {
                source: "META",
                externalEventId,
              },
            });
          } else {
            throw error;
          }
        }
      }

      if (!receipt) {
        throw new Error("Could not create or locate Meta webhook receipt");
      }

      if (receipt.processedAt) {
        return response.status(200).json({
          success: true,
          duplicate: true,
        });
      }

      await metaWebhookQueue.add(
        "process-meta-webhook",
        {
          receiptId: receipt.id,
        },
        {
          jobId: `meta_${receipt.id}`,
          attempts: 5,
          backoff: {
            type: "exponential",
            delay: 2000,
          },
          removeOnComplete: {
            count: 1000,
          },
          removeOnFail: {
            count: 1000,
          },
        },
      );

      console.log("[Meta Webhook] Receipt queued:", receipt.id);
      return response.status(200).json({
        success: true,
      });
    } catch (error) {
      console.error("[Meta Webhook] Processing failed:", error);

      return response.status(503).json({
        success: false,
        message: "Webhook temporarily unavailable",
      });
    }
  },
);

export default router;
