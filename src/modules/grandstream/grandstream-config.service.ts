import { normalizeSaudiDid } from "./grandstream-did.util";
import type { PrismaClient } from "../../../generated/prisma/client";
import type { Queue } from "bullmq";

export type ConfigJobPayload = { configJobId: string };

export class GrandstreamConfigService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly queue: Queue<ConfigJobPayload>,
  ) {}

  async upsertPhoneNumber(input: {
    organizationId: string;
    phoneNumber: string;
    ringGroupId: string;
    trunkKey?: string | null;
    enabled?: boolean;
  }) {
    const phoneNumber = normalizeSaudiDid(input.phoneNumber);
    const result = await this.prisma.$transaction(
      async (tx) => {
        const group = await tx.pbxRingGroup.findFirst({
          where: {
            id: input.ringGroupId,
            organizationId: input.organizationId,
            enabled: true,
          },
        });
        if (!group?.pbxServerId)
          throw new Error("Ring group requires an explicit PBX mapping");
        const trunkKey = input.trunkKey?.trim();
        if (!trunkKey) throw new Error("Explicit SIP trunk mapping required");
        const trunks = await tx.pbxTrunk.findMany({
          where: {
            pbxServerId: group.pbxServerId,
            organizationId: input.organizationId,
            name: trunkKey,
            trunkType: "SIP",
            enabled: true,
            server: { enabled: true },
          },
          take: 2,
        });
        if (trunks.length !== 1 || trunks[0].name !== trunkKey)
          throw new Error("SIP trunk mapping unavailable or ambiguous");
        const trunk = trunks[0];
        const existing = await tx.pbxPhoneNumber.findUnique({
          where: { phoneNumber },
        });
        if (existing && existing.organizationId !== input.organizationId) {
          throw new Error("DID already belongs to another organization");
        }
        const row = existing
          ? await tx.pbxPhoneNumber.update({
              where: { id: existing.id },
              data: {
                ringGroupId: input.ringGroupId,
                trunkKey: trunk.name,
                pbxTrunkId: trunk.id,
                enabled: input.enabled ?? true,
                version: { increment: 1 },
                syncStatus: "PENDING",
              },
            })
          : await tx.pbxPhoneNumber.create({
              data: {
                organizationId: input.organizationId,
                phoneNumber,
                ringGroupId: input.ringGroupId,
                trunkKey: trunk.name,
                pbxTrunkId: trunk.id,
                enabled: input.enabled ?? true,
              },
            });
        const job = await tx.pbxConfigJob.create({
          data: {
            organizationId: input.organizationId,
            phoneNumberId: row.id,
            version: row.version,
          },
        });
        return { row, job };
      },
      { isolationLevel: "Serializable" },
    );

    let queued = true;
    try {
      await this.queue.add(
        "sync-did",
        { configJobId: result.job.id },
        {
          jobId: result.job.id,
          attempts: 3,
          backoff: { type: "exponential", delay: 2000 },
          removeOnComplete: { age: 86400 },
          removeOnFail: false,
        },
      );
    } catch {
      queued = false;
    }
    return { phoneNumber: result.row, configJobId: result.job.id, queued };
  }

  async reconcilePendingConfigJobs(limit = 100) {
    const jobs = await this.prisma.pbxConfigJob.findMany({
      where: { status: "PENDING" },
      orderBy: { createdAt: "asc" },
      take: limit,
    });
    for (const job of jobs) {
      await this.queue.add(
        "sync-did",
        { configJobId: job.id },
        {
          jobId: job.id,
          attempts: 3,
          backoff: { type: "exponential", delay: 2000 },
          removeOnComplete: { age: 86400 },
          removeOnFail: false,
        },
      );
    }
    return jobs.length;
  }
}
