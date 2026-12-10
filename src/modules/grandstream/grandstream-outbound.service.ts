import type { PrismaClient } from "../../../generated/prisma/client";
import type { Queue } from "bullmq";
import { normalizeSaudiDid } from "./grandstream-did.util";
export type OutboundJobPayload = { configJobId: string };
export interface OutboundRouteInput {
  organizationId: string;
  name: string;
  dialPattern: string;
  trunkKey: string;
  stripDigits?: number;
  prependDigits?: string;
  callerId?: string | null;
  enabled?: boolean;
  priority?: number;
}

export class GrandstreamOutboundService {
  constructor(
    private readonly db: PrismaClient,
    private readonly queue: Queue<OutboundJobPayload>,
  ) {}

  async list(organizationId: string) {
    return this.db.pbxOutboundRoute.findMany({
      where: { organizationId },
      orderBy: [{ priority: "asc" }, { createdAt: "desc" }],
    });
  }

  async save(input: OutboundRouteInput, routeId?: string) {
    const name = input.name.trim();
    const dialPattern = input.dialPattern.trim();
    const trunkKey = input.trunkKey.trim();

    if (!name || !trunkKey || !dialPattern)
      throw new Error("Missing outbound route fields");
    if (!/^[0-9XxZNzn!.+*#_-]{1,100}$/.test(dialPattern))
      throw new Error("Invalid dial pattern");
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(trunkKey))
      throw new Error("Invalid trunk key");

    const callerId = input.callerId ? normalizeSaudiDid(input.callerId) : null;
    const data = {
      name,
      dialPattern,
      trunkKey,
      stripDigits: input.stripDigits ?? 0,
      prependDigits: input.prependDigits ?? "",
      callerId,
      enabled: input.enabled ?? true,
      priority: input.priority ?? 100,
      syncStatus: "PENDING" as const,
    };

    const result = await this.db.$transaction(async (tx) => {
      let route;
      if (routeId) {
        const current = await tx.pbxOutboundRoute.findFirst({
          where: {
            id: routeId,
            organizationId: input.organizationId,
          },
        });

        if (!current) throw new Error("Outbound route not found");
        route = await tx.pbxOutboundRoute.update({
          where: {
            id: routeId,
          },
          data: {
            ...data,
            version: { increment: 1 },
          },
        });
      } else {
        route = await tx.pbxOutboundRoute.create({
          data: {
            ...data,
            organizationId: input.organizationId,
          },
        });
      }
      const job = await tx.pbxOutboundConfigJob.create({
        data: {
          organizationId: input.organizationId,
          routeId: route.id,
          version: route.version,
        },
      });
      return { route, job };
    });
    let queued = true;
    try {
      await this.queue.add(
        "sync-outbound",
        { configJobId: result.job.id },
        {
          jobId: result.job.id,
          attempts: 3,
          backoff: {
            type: "exponential",
            delay: 2000,
          },
          removeOnComplete: {
            age: 86400,
          },
          removeOnFail: false,
        },
      );
    } catch (error) {
      queued = false;
      console.error(
        "[PBX Outbound] Redis enqueue failed; DB job retained",
        error,
      );
    }
    return { ...result, queued };
  }

  async reconcilePending(limit = 100): Promise<number> {
    const jobs = await this.db.pbxOutboundConfigJob.findMany({
      where: { status: "PENDING" },
      orderBy: { createdAt: "asc" },
      take: limit,
    });
    for (const job of jobs) {
      await this.queue.add(
        "sync-outbound",
        { configJobId: job.id },
        {
          jobId: job.id,
          attempts: 3,
          backoff: {
            type: "exponential",
            delay: 2000,
          },
          removeOnComplete: { age: 86400 },
          removeOnFail: false,
        },
      );
    }
    return jobs.length;
  }
}
