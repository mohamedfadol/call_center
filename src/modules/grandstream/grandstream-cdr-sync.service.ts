import { createHash } from "node:crypto";

import prisma from "../../../shared/prisma";
import type { GrandstreamClient } from "./grandstream.client";
import { createPbxClient } from "./grandstream-client.factory";
import type { GrandstreamCdrRecord } from "./grandstream.client";
import { normalizeCdrRecord } from "./grandstream-cdr.service";

const PAGE_SIZE = 100;
const MAX_PAGES = 20;

const DEFAULT_INTERVAL_MINUTES = 5;
const DEFAULT_LOOKBACK_MINUTES = 30;
const DEFAULT_SETTLE_DELAY_SECONDS = 60;

type SyncTrigger = "STARTUP" | "INTERVAL" | "RECONNECTED";
type SyncMode = "AUDIT_ONLY" | "IMPORT";

type SyncSummary = {
  trigger: SyncTrigger;
  fetched: number;
  matched: number;
  unmatched: number;
  ambiguous: number;
  differentStatus: number;
  differentDuration: number;
  differentTalkSeconds: number;
  failed: number;
  imported: number;
  deferredImports: number;
  failedServers: number;
  recordingsCreated: number;
  recordingsUpdated: number;
};

type RecordingMetadata = {
  providerRecordingId: string;
  cdrId: string | null;
  fileName: string;
  storageKey: string;
  durationSeconds: number | null;
  fileSizeBytes: bigint | null;
  recordedAt: Date | null;
};

function positiveInteger(value: string | undefined, fallback: number): number {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : fallback;
}

function pbxOffsetMinutes(): number {
  const offset = process.env.GRANDSTREAM_CDR_UTC_OFFSET ?? "+03:00";
  const match = /^([+-])(\d{2}):(\d{2})$/.exec(offset);

  if (!match) {
    throw new Error("Invalid GRANDSTREAM_CDR_UTC_OFFSET");
  }

  const minutes = Number(match[2]) * 60 + Number(match[3]);

  if (Number(match[2]) > 23 || Number(match[3]) > 59) {
    throw new Error("Invalid GRANDSTREAM_CDR_UTC_OFFSET");
  }

  return (match[1] === "+" ? 1 : -1) * minutes;
}

function formatPbxTime(date: Date): string {
  const shifted = new Date(date.getTime() + pbxOffsetMinutes() * 60_000);

  return shifted.toISOString().slice(0, 19).replace("T", " ");
}

function normalizeStatus(
  disposition: string,
): "ENDED" | "NO_ANSWER" | "FAILED" | null {
  switch (disposition.toUpperCase()) {
    case "ANSWERED":
      return "ENDED";
    case "NO_ANSWER":
    case "NOANSWER":
      return "NO_ANSWER";
    case "BUSY":
    case "FAILED":
    case "CONGESTION":
      return "FAILED";
    default:
      return null;
  }
}

function entriesOf(record: GrandstreamCdrRecord): Record<string, unknown>[] {
  const result: Record<string, unknown>[] = [];

  const append = (value: unknown): void => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      result.push(value as Record<string, unknown>);
    }
  };

  append(record.main_cdr);

  for (const key of Object.keys(record).sort()) {
    if (/^sub_cdr_\d+$/.test(key)) {
      append(record[key]);
    }
  }

  if (!result.length) append(record);
  return result;
}

function getUniqueIds(record: GrandstreamCdrRecord): string[] {
  const ids = new Set<string>();

  for (const entry of entriesOf(record)) {
    const id = String(entry.uniqueid ?? "").trim();
    if (id) ids.add(id);
  }

  return [...ids];
}

function parseDescription(raw: string): {
  durationSeconds: number | null;
  fileSizeBytes: bigint | null;
  recordedAt: Date | null;
} {
  const duration = /(?:^|,)duration=(\d+)/.exec(raw);
  const size = /(?:^|,)size=(\d+)B?/.exec(raw);
  const started = /(?:^|,)start-time=(\d+)/.exec(raw);

  const seconds = duration ? Number(duration[1]) : null;
  const bytes = size ? BigInt(size[1]) : null;
  const epoch = started ? Number(started[1]) : null;

  return {
    durationSeconds:
      seconds !== null && Number.isSafeInteger(seconds) ? seconds : null,
    fileSizeBytes: bytes,
    recordedAt:
      epoch !== null && Number.isSafeInteger(epoch)
        ? new Date(epoch * 1000)
        : null,
  };
}

function extractRecordings(
  record: GrandstreamCdrRecord,
  organizationId: string,
  pbxServerId: string,
): RecordingMetadata[] {
  const result = new Map<string, RecordingMetadata>();

  for (const entry of entriesOf(record)) {
    const paths = String(entry.recordfiles ?? "")
      .split("@")
      .map((value) => value.trim())
      .filter(Boolean);

    const descriptions = String(entry.recordfiles_desc ?? "")
      .split("@")
      .map((value) => value.trim());

    paths.forEach((storageKey, index) => {
      // Accept only relative WAV paths from the PBX.
      if (
        storageKey.startsWith("/") ||
        storageKey.includes("\\") ||
        storageKey.split("/").includes("..") ||
        !/^[a-zA-Z0-9_./-]+\.wav$/i.test(storageKey)
      ) {
        console.warn("[Grandstream Recording] Invalid file path", {
          cdrId: record.cdr,
        });
        return;
      }

      const fileName = storageKey.split("/").pop()!;
      const metadata = parseDescription(descriptions[index] ?? "");

      const providerRecordingId = createHash("sha256")
        .update(`${organizationId}:${pbxServerId}:GRANDSTREAM:${storageKey}`)
        .digest("hex");

      if (!result.has(providerRecordingId)) {
        result.set(providerRecordingId, {
          providerRecordingId,
          cdrId: String(record.cdr ?? "") || null,
          fileName,
          storageKey,
          ...metadata,
        });
      }
    });
  }

  return [...result.values()];
}

export class GrandstreamCdrSyncService {
  private readonly intervalMs =
    positiveInteger(
      process.env.GRANDSTREAM_CDR_SYNC_INTERVAL_MINUTES,
      DEFAULT_INTERVAL_MINUTES,
    ) * 60_000;
  private readonly lookbackMs =
    positiveInteger(
      process.env.GRANDSTREAM_CDR_SYNC_LOOKBACK_MINUTES,
      DEFAULT_LOOKBACK_MINUTES,
    ) * 60_000;
  private readonly settleDelayMs =
    positiveInteger(
      process.env.GRANDSTREAM_CDR_SETTLE_DELAY_SECONDS,
      DEFAULT_SETTLE_DELAY_SECONDS,
    ) * 1000;
  private readonly mode: SyncMode =
    process.env.GRANDSTREAM_CDR_SYNC_MODE === "IMPORT"
      ? "IMPORT"
      : "AUDIT_ONLY";

  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private started = false;
  private stopped = false;

  start(): void {
    if (this.started) return;

    if (process.env.GRANDSTREAM_CDR_SYNC_ENABLED !== "true") {
      console.log("[Grandstream CDR Sync] Disabled");
      return;
    }

    this.started = true;
    this.stopped = false;

    console.log("[Grandstream CDR Sync] Started", {
      mode: this.mode,
      intervalMinutes: this.intervalMs / 60_000,
      lookbackMinutes: this.lookbackMs / 60_000,
    });

    this.timer = setInterval(() => {
      void this.sync("INTERVAL").catch((error) => {
        console.error("[Grandstream CDR Sync] Interval failed", error);
      });
    }, this.intervalMs);
  }

  stop(): void {
    this.stopped = true;
    this.started = false;

    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }

    console.log("[Grandstream CDR Sync] Stopped");
  }

  private async fetchRecords(
    client: GrandstreamClient,
    from: Date,
    to: Date,
  ): Promise<GrandstreamCdrRecord[]> {
    if (to.getTime() < from.getTime()) {
      throw new Error("Invalid Grandstream CDR date range");
    }

    const startTime = formatPbxTime(from).slice(0, 10) + " 00:00:00";
    const endTime = formatPbxTime(to).slice(0, 10) + " 23:59:59";

    const records: GrandstreamCdrRecord[] = [];

    console.log("[Grandstream CDR Sync] Fetching full days", {
      requestedFrom: formatPbxTime(from),
      requestedTo: formatPbxTime(to),
      apiStart: startTime,
      apiEnd: endTime,
    });

    for (let page = 0; page < MAX_PAGES; page++) {
      if (this.stopped) return [];

      const batch = await client.getCdrRecords({
        startTime,
        endTime,
        offset: page * PAGE_SIZE,
        numRecords: PAGE_SIZE,
      });

      records.push(...batch);

      if (batch.length < PAGE_SIZE) {
        break;
      }

      if (page === MAX_PAGES - 1) {
        throw new Error("Grandstream CDR pagination limit reached");
      }
    }

    const lowerBound = formatPbxTime(from);
    const upperBound = formatPbxTime(to);

    const filtered = records.filter((record) => {
      const value = record.main_cdr?.start ?? record.start;
      if (typeof value !== "string") {
        return false;
      }

      const timestamp = value.trim().replace("T", " ").slice(0, 19);
      if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(timestamp)) {
        return false;
      }

      return timestamp >= lowerBound && timestamp <= upperBound;
    });

    console.log("[Grandstream CDR Sync] Filtered records", {
      fetchedFromApi: records.length,
      withinWindow: filtered.length,
      skippedOutsideWindow: records.length - filtered.length,
    });

    return filtered;
  }

  private async syncRecordings(
    record: GrandstreamCdrRecord,
    pbxCallId: string,
    organizationId: string,
    pbxServerId: string,
  ): Promise<{ created: number; updated: number }> {
    const recordings = extractRecordings(record, organizationId, pbxServerId);

    let created = 0;
    let updated = 0;

    for (const recording of recordings) {
      const previous = await prisma.pbxCallRecording.findMany({
        where: {
          pbxCallId,
          organizationId,
          provider: "GRANDSTREAM",
          storageKey: recording.storageKey,
        },
        select: { id: true, providerRecordingId: true },
        take: 2,
      });

      if (previous.length > 1) {
        throw new Error("Ambiguous existing recording path");
      }

      if (previous.length === 1) {
        await prisma.pbxCallRecording.update({
          where: { id: previous[0].id },
          data: {
            cdrId: recording.cdrId,
            fileName: recording.fileName,
            durationSeconds: recording.durationSeconds,
            fileSizeBytes: recording.fileSizeBytes,
            recordedAt: recording.recordedAt,
            lastSyncedAt: new Date(),
          },
        });
        updated++;
        continue;
      }

      const where = {
        provider_providerRecordingId: {
          provider: "GRANDSTREAM",
          providerRecordingId: recording.providerRecordingId,
        },
      } as const;

      const existing = await prisma.pbxCallRecording.findUnique({
        where,
        select: {
          id: true,
          pbxCallId: true,
          organizationId: true,
        },
      });

      if (
        existing &&
        (existing.pbxCallId !== pbxCallId ||
          existing.organizationId !== organizationId)
      ) {
        console.warn("[Grandstream Recording] Ownership conflict", {
          cdrId: recording.cdrId,
        });
        continue;
      }

      if (!existing)
        await prisma.pbxCallRecording.create({
          data: {
            organization: {
              connect: { id: organizationId },
            },
            call: {
              connect: { id: pbxCallId },
            },
            provider: "GRANDSTREAM",
            providerRecordingId: recording.providerRecordingId,
            cdrId: recording.cdrId,
            fileName: recording.fileName,
            storageKey: recording.storageKey,
            mimeType: "audio/wav",
            durationSeconds: recording.durationSeconds,
            fileSizeBytes: recording.fileSizeBytes,
            recordedAt: recording.recordedAt,
            status: "PENDING",
            lastSyncedAt: new Date(),
          },
        });
      else
        await prisma.pbxCallRecording.update({
          where: { id: existing.id },
          data: {
            cdrId: recording.cdrId,
            fileName: recording.fileName,
            storageKey: recording.storageKey,
            durationSeconds: recording.durationSeconds,
            fileSizeBytes: recording.fileSizeBytes,
            recordedAt: recording.recordedAt,
            lastSyncedAt: new Date(),
          },
        });

      if (existing) updated++;
      else created++;
    }

    return { created, updated };
  }

  async sync(trigger: SyncTrigger = "INTERVAL"): Promise<SyncSummary | null> {
    if (
      this.running ||
      this.stopped ||
      process.env.GRANDSTREAM_CDR_SYNC_ENABLED !== "true"
    ) {
      return null;
    }

    this.running = true;
    const summary: SyncSummary = {
      trigger,
      fetched: 0,
      matched: 0,
      unmatched: 0,
      ambiguous: 0,
      differentStatus: 0,
      differentDuration: 0,
      differentTalkSeconds: 0,
      failed: 0,
      imported: 0,
      deferredImports: 0,
      failedServers: 0,
      recordingsCreated: 0,
      recordingsUpdated: 0,
    };

    try {
      const servers = await prisma.pbxServer.findMany({
        where: { enabled: true },
        select: { id: true, code: true },
        orderBy: { id: "asc" },
      });
      const to = new Date(Date.now() - this.settleDelayMs);
      const from = new Date(to.getTime() - this.lookbackMs);

      console.log("[Grandstream CDR Sync] Started", {
        trigger,
        mode: this.mode,
        from: formatPbxTime(from),
        to: formatPbxTime(to),
      });

      for (const server of servers) {
        if (this.stopped) break;
        let client: GrandstreamClient | undefined;
        try {
          client = await createPbxClient(prisma, server.id);
          console.log("[Grandstream CDR Sync] PBX started", {
            pbxServerId: server.id,
            serverCode: server.code,
          });
          const records = await this.fetchRecords(client, from, to);
          if (this.stopped) break;
          summary.fetched += records.length;

          for (const rawRecord of records) {
            if (this.stopped) break;

            try {
              const ids = getUniqueIds(rawRecord);
              const normalized = normalizeCdrRecord(rawRecord);

              if (
                ids.length !== 1 ||
                !normalized ||
                normalized.ambiguous ||
                normalized.uniqueid !== ids[0]
              ) {
                summary.ambiguous++;
                continue;
              }

              const uniqueid = ids[0];
              const expectedStatus = normalizeStatus(normalized.disposition);

              const call = await prisma.pbxCall.findUnique({
                where: {
                  pbxServerId_provider_providerCallId: {
                    pbxServerId: server.id,
                    provider: "GRANDSTREAM",
                    providerCallId: uniqueid,
                  },
                },
              });

              if (!call) {
                summary.unmatched++;
                if (this.mode === "IMPORT") summary.deferredImports++;
                console.log(
                  "[Grandstream CDR Sync] Unmatched record deferred",
                  {
                    pbxServerId: server.id,
                    cdrId: rawRecord.cdr,
                    uniqueid,
                  },
                );
                continue;
              }
              summary.matched++;
              const organizationId = call.organizationId;
              const differences: Record<
                string,
                { database: unknown; cdr: unknown }
              > = {};
              if (expectedStatus && expectedStatus !== call.status) {
                summary.differentStatus++;
                differences.status = {
                  database: call.status,
                  cdr: expectedStatus,
                };
              }

              if (
                normalized.durationSeconds !== null &&
                call.durationSeconds !== null &&
                normalized.durationSeconds !== call.durationSeconds
              ) {
                summary.differentDuration++;
                differences.durationSeconds = {
                  database: call.durationSeconds,
                  cdr: normalized.durationSeconds,
                };
              }

              if (
                normalized.talkSeconds !== null &&
                call.talkSeconds !== null &&
                normalized.talkSeconds !== call.talkSeconds
              ) {
                summary.differentTalkSeconds++;
                differences.talkSeconds = {
                  database: call.talkSeconds,
                  cdr: normalized.talkSeconds,
                };
              }

              if (Object.keys(differences).length) {
                console.log("[Grandstream CDR Sync] Differences detected", {
                  callId: call.id,
                  uniqueid,
                  differences,
                });
              }

              if (this.mode === "IMPORT" && organizationId) {
                const result = await this.syncRecordings(
                  rawRecord,
                  call.id,
                  organizationId,
                  server.id,
                );

                summary.recordingsCreated += result.created;
                summary.recordingsUpdated += result.updated;
              }
            } catch (error) {
              summary.failed++;
              console.error("[Grandstream CDR Sync] Record failed", {
                pbxServerId: server.id,
                cdrId: rawRecord.cdr,
                error,
              });
            }
          }
        } catch (error) {
          summary.failedServers++;
          console.error("[Grandstream CDR Sync] PBX failed", {
            pbxServerId: server.id,
            error,
          });
        } finally {
          if (client) {
            try {
              await client.logout();
            } catch (error) {
              console.warn("[Grandstream CDR Sync] PBX logout failed", {
                pbxServerId: server.id,
                error,
              });
            }
          }
        }
      }

      console.log("[Grandstream CDR Sync] Completed", summary);
      return summary;
    } finally {
      this.running = false;
    }
  }
}
