import {
  resolveOwnedTrunk,
  readLiveTrunks,
} from "./grandstream-trunk-ownership.service";
import { Queue, Worker, type ConnectionOptions } from "bullmq";
import type { PrismaClient } from "../../../generated/prisma/client";
import type { ConfigJobPayload } from "./grandstream-config.service";
import { GrandstreamClient } from "./grandstream.client";
import { createPbxClient } from "./grandstream-client.factory";
import { inboundSchema, inspectInbound } from "./grandstream-routing.service";

export const GRANDSTREAM_CONFIG_QUEUE = "grandstream-config-sync";
export function createGrandstreamConfigQueue(connection: ConnectionOptions) {
  return new Queue<ConfigJobPayload>(GRANDSTREAM_CONFIG_QUEUE, { connection });
}

export function createGrandstreamConfigWorker(
  prisma: PrismaClient,
  connection: ConnectionOptions,
) {
  return new Worker<ConfigJobPayload>(
    GRANDSTREAM_CONFIG_QUEUE,
    async (job) => {
      const dbJob = await prisma.pbxConfigJob.findUnique({
        where: { id: job.data.configJobId },
        include: { phoneNumber: true },
      });
      if (!dbJob || dbJob.status !== "PENDING") return;
      const phone = dbJob.phoneNumber;
      const claimed = await prisma.pbxConfigJob.updateMany({
        where: {
          id: dbJob.id,
          status: "PENDING",
        },
        data: {
          status: "PROCESSING",
          attempts: {
            increment: 1,
          },
        },
      });

      if (!claimed.count) return;
      let client: GrandstreamClient | undefined;

      const finish = async (report: string) => {
        await prisma.$transaction([
          prisma.pbxConfigJob.update({
            where: { id: dbJob.id },
            data: { status: "MANUAL_REQUIRED", errorMessage: report },
          }),
          prisma.pbxPhoneNumber.updateMany({
            where: { id: phone.id, version: dbJob.version },
            data: { syncStatus: "MANUAL_REQUIRED" },
          }),
        ]);
      };

      try {
        if (
          phone.version !== dbJob.version ||
          phone.organizationId !== dbJob.organizationId
        )
          throw new Error("Stale job or organization mismatch");
        const group = await prisma.pbxRingGroup.findFirst({
          where: {
            id: phone.ringGroupId,
            organizationId: phone.organizationId,
            enabled: true,
          },
        });

        if (!group) throw new Error("Ring group unavailable");
        if (!group.pbxServerId || !phone.pbxTrunkId)
          throw new Error("Missing PBX mapping");
        if (
          (await prisma.pbxRingGroup.count({
            where: {
              extension: group.extension,
              pbxServerId: group.pbxServerId,
            },
          })) !== 1
        )
          throw new Error("Shared PBX ring group extension conflict");
        if (!phone.enabled)
          throw new Error("Disabled DID requires manual review");
        const trunk = await resolveOwnedTrunk(
          prisma,
          group.pbxServerId,
          phone.organizationId,
          phone.pbxTrunkId,
          phone.trunkKey,
        );
        client = await createPbxClient(prisma, group.pbxServerId);
        const live = await readLiveTrunks(client);
        if (
          !live.some(
            (t) =>
              t.externalTrunkId === trunk.externalTrunkId &&
              t.name === trunk.name,
          )
        )
          throw new Error("Trunk identity changed; manual review required");
        const input = inboundSchema.parse({
          name: `BV-${phone.phoneNumber.slice(1)}`,
          trunkName: trunk.name,
          did: phone.phoneNumber,
          ringGroup: group.extension,
          autoRecording: true,
          disabled: true,
        });
        const check = await inspectInbound(client, input);

        if (String(check.trunkIndex) !== trunk.externalTrunkId)
          throw new Error("Trunk index changed during preflight");
        if (!check.canCreate) {
          await finish(
            "EXACT_ROUTE_EXISTS: existing route not adopted automatically",
          );
          return;
        }

        await finish(
          "READY_FOR_REVIEW: verified tenant trunk; automatic PBX writes disabled during ownership rollout",
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await finish(`PREFLIGHT_BLOCKED: ${message}`.slice(0, 1800));
      } finally {
        if (client) await client.logout().catch(() => undefined);
      }
    },
    { connection, concurrency: 1 },
  );
}
