import { Worker, type ConnectionOptions } from "bullmq";
import type { PrismaClient } from "../../../generated/prisma/client";
import { createGrandstreamConfigWorker } from "./grandstream-config.queue";
import { OUTBOUND_QUEUE_NAME } from "./grandstream-routing.queue";
import type { OutboundJobPayload } from "./grandstream-outbound.service";

export function createRoutingWorkers(
  db: PrismaClient,
  connection: ConnectionOptions,
) {
  const inbound = createGrandstreamConfigWorker(db, connection);
  const outbound = new Worker<OutboundJobPayload>(
    OUTBOUND_QUEUE_NAME,
    async (job) => {
      const record = await db.pbxOutboundConfigJob.findUnique({
        where: { id: job.data.configJobId },
        include: { route: true },
      });

      if (!record || record.status !== "PENDING") {
        return;
      }

      if (record.route.version !== record.version) {
        await db.pbxOutboundConfigJob.update({
          where: { id: record.id },
          data: {
            status: "MANUAL_REQUIRED",
            errorMessage: "Superseded by newer route version",
          },
        });
        return;
      }

      const claimed = await db.pbxOutboundConfigJob.updateMany({
        where: {
          id: record.id,
          status: "PENDING",
        },
        data: {
          status: "PROCESSING",
          attempts: { increment: 1 },
        },
      });

      if (!claimed.count) {
        return;
      }

      await db.$transaction([
        db.pbxOutboundConfigJob.update({
          where: { id: record.id },
          data: {
            status: "MANUAL_REQUIRED",
            errorMessage:
              "Configure outbound route in Grandstream GUI; verify actual PBX configuration",
          },
        }),
        db.pbxOutboundRoute.update({
          where: { id: record.routeId },
          data: { syncStatus: "MANUAL_REQUIRED" },
        }),
      ]);
    },
    {
      connection,
      concurrency: 1,
    },
  );

  inbound.on("failed", (job, error) => {
    console.error("[PBX Inbound Worker] Failed", job?.id, error);
  });
  outbound.on("failed", (job, error) => {
    console.error("[PBX Outbound Worker] Failed", job?.id, error);
  });
  return { inbound, outbound };
}
