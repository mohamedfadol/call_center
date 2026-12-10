import prisma from "../../../shared/prisma";
import { createPbxClient } from "./grandstream-client.factory";
import type {
  GrandstreamClient,
  GrandstreamCdrRecord,
} from "./grandstream.client";
import { GrandstreamCdrService } from "./grandstream-cdr.service";
import type { GrandstreamCallTrackerService } from "./grandstream-call-tracker.service";

type RecoveryTrigger = "STARTUP" | "RECONNECTED" | "INTERVAL";
const ACTIVE_STATUSES = [
  "REQUESTED",
  "INITIATED",
  "RINGING",
  "ANSWERED",
] as const;
const PAGE_SIZE = 100;
const MAX_PAGES = 20;
const MAX_CALLS = 100;
const MIN_AGE_MS = 120_000;
const MAX_AGE_MS = 30 * 86400_000;

function day(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: process.env.GRANDSTREAM_TIMEZONE ?? "Asia/Riyadh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

async function snapshot(client: GrandstreamClient) {
  const bridged = await client.getBridgedChannels();
  const unbridged = await client.getUnbridgedChannels();
  return {
    busy: bridged.length > 0 || unbridged.length > 0,
    bridged: bridged.length,
    unbridged: unbridged.length,
  };
}

async function fetchDay(
  client: GrandstreamClient,
  date: string,
): Promise<GrandstreamCdrRecord[]> {
  const records: GrandstreamCdrRecord[] = [];
  const seen = new Set<string>();
  for (let page = 0; page < MAX_PAGES; page++) {
    const batch = await client.getCdrRecords({
      startTime: `${date} 00:00:00`,
      endTime: `${date} 23:59:59`,
      offset: page * PAGE_SIZE,
      numRecords: PAGE_SIZE,
    });
    for (const record of batch) {
      const id = String(record.cdr ?? "").trim();
      if (id && seen.has(id))
        throw new Error("Repeated CDR ID during pagination");
      if (id) seen.add(id);
      records.push(record);
    }

    if (batch.length < PAGE_SIZE) return records;
  }
  throw new Error("Recovery CDR pagination limit reached");
}

export class GrandstreamRecoveryService {
  private running = false;
  private readonly cursors = new Map<string, string>();
  constructor(_tracker: GrandstreamCallTrackerService) {}

  async auditUnfinishedCalls(trigger: RecoveryTrigger): Promise<void> {
    if (this.running) return;
    this.running = true;
    let failedServers = 0;
    try {
      const servers = await prisma.pbxServer.findMany({
        where: { enabled: true },
        select: { id: true, code: true },
        orderBy: { id: "asc" },
      });
      const unmapped = await prisma.pbxCall.count({
        where: {
          provider: "GRANDSTREAM",
          pbxServerId: null,
          status: { in: [...ACTIVE_STATUSES] },
        },
      });
      console.log("[Grandstream Recovery] Started", {
        trigger,
        servers: servers.length,
        unmapped,
      });
      for (const server of servers) {
        let client: GrandstreamClient | undefined;
        const context = { pbxServerId: server.id, serverCode: server.code };
        try {
          client = await createPbxClient(prisma, server.id);
          const active = await snapshot(client);
          if (active.busy) {
            console.log("[Grandstream Recovery] Active channels deferred", {
              ...context,
              ...active,
            });
            continue;
          }
          const now = Date.now();
          const calls = await prisma.pbxCall.findMany({
            where: {
              provider: "GRANDSTREAM",
              pbxServerId: server.id,
              providerCallId: { not: null },
              status: { in: [...ACTIVE_STATUSES] },
              requestedAt: {
                gte: new Date(now - MAX_AGE_MS),
                lte: new Date(now - MIN_AGE_MS),
              },
              updatedAt: { lte: new Date(now - MIN_AGE_MS) },
              ...(this.cursors.has(server.id)
                ? { id: { gt: this.cursors.get(server.id)! } }
                : {}),
            },
            orderBy: { id: "asc" },
            take: MAX_CALLS,
            select: {
              id: true,
              organizationId: true,
              pbxServerId: true,
              providerCallId: true,
              caller: true,
              callee: true,
              status: true,
              requestedAt: true,
              initiatedAt: true,
              updatedAt: true,
            },
          });
          if (!calls.length) this.cursors.delete(server.id);
          const cdr = new GrandstreamCdrService();
          const cache = new Map<string, GrandstreamCdrRecord[]>();
          const results: Record<string, number> = {};
          for (const call of calls) {
            if (!call.pbxServerId || !call.providerCallId) continue;
            const date = day(call.initiatedAt ?? call.requestedAt);
            try {
              let records = cache.get(date);

              if (!records) {
                records = await fetchDay(client, date);
                cache.set(date, records);
              }

              if ((await snapshot(client)).busy) {
                console.log(
                  "[Grandstream Recovery] Device became busy",
                  context,
                );
                break;
              }

              const result = await cdr.reconcileCall(
                { ...call, pbxServerId: call.pbxServerId },
                records,
              );
              results[result] = (results[result] ?? 0) + 1;
              this.cursors.set(server.id, call.id);
            } catch (error) {
              results.ERROR = (results.ERROR ?? 0) + 1;
              failedServers++;
              console.error("[Grandstream Recovery] Call audit failed", {
                ...context,
                callId: call.id,
                error,
              });
              break;
            }
          }
          console.log("[Grandstream Recovery] PBX completed", {
            ...context,
            inspected: calls.length,
            results,
          });
        } catch (error) {
          failedServers++;
          console.error("[Grandstream Recovery] PBX failed", {
            ...context,
            error,
          });
        } finally {
          if (client) {
            try {
              await client.logout();
            } catch (error) {
              console.warn("[Grandstream Recovery] Logout failed", {
                ...context,
                error,
              });
            }
          }
        }
      }
      console.log("[Grandstream Recovery] Completed", {
        trigger,
        failedServers,
      });
      if (failedServers)
        throw new Error(`${failedServers} PBX recovery audits failed`);
    } finally {
      this.running = false;
    }
  }
}
