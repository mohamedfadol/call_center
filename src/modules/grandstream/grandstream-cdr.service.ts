import prisma from "../../../shared/prisma";
import type { PbxCallStatus } from "../../../generated/prisma/client";
import type { GrandstreamCdrRecord } from "./grandstream.client";

const ACTIVE_STATUSES = [
  "REQUESTED",
  "INITIATED",
  "RINGING",
  "ANSWERED",
] as const satisfies readonly PbxCallStatus[];

const MATCH_WINDOW_MS = 90_000;

type UnfinishedCall = {
  id: string;
  pbxServerId: string;
  organizationId: string;
  updatedAt: Date;
  caller: string;
  callee: string;
  providerCallId: string | null;
  status: PbxCallStatus;
  requestedAt: Date;
  initiatedAt: Date | null;
};

type CdrEntry = GrandstreamCdrRecord & {
  AcctId?: string;
  session?: string;
};

type NormalizedCdr = {
  cdrId: string | null;
  uniqueid: string | null;
  session: string | null;
  caller: string;
  callee: string;
  startedAt: Date | null;
  endedAt: Date | null;
  disposition: string;
  durationSeconds: number | null;
  talkSeconds: number | null;
  ambiguous: boolean;
};

export type ReconcileResult =
  | "UPDATED"
  | "DRY_RUN"
  | "NO_MATCH"
  | "AMBIGUOUS"
  | "SKIPPED";

function nonEmpty(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") {
    return null;
  }

  const result = String(value).trim();
  return result || null;
}

function parsePbxDate(value: unknown): Date | null {
  const raw = nonEmpty(value);
  if (!raw) {
    return null;
  }

  const offset = process.env.GRANDSTREAM_CDR_UTC_OFFSET ?? "+03:00";
  const normalized = raw.replace(" ", "T");
  const timestamp = /(?:Z|[+-]\d{2}:\d{2})$/i.test(normalized)
    ? normalized
    : `${normalized}${offset}`;
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? null : date;
}

function parseSeconds(value: unknown): number | null {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) {
    return null;
  }

  return Math.floor(number);
}

function normalizeDisposition(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "_");
}

function getCdrEntries(record: GrandstreamCdrRecord): CdrEntry[] {
  const entries: CdrEntry[] = [];
  const main = record.main_cdr;
  if (main && typeof main === "object") {
    entries.push(main);
  }

  const subKeys = Object.keys(record)
    .filter((key) => /^sub_cdr_\d+$/.test(key))
    .sort((a, b) => {
      const aNumber = Number(a.replace("sub_cdr_", ""));
      const bNumber = Number(b.replace("sub_cdr_", ""));
      return aNumber - bNumber;
    });

  for (const key of subKeys) {
    const value = record[key];

    if (value && typeof value === "object" && !Array.isArray(value)) {
      entries.push(value as CdrEntry);
    }
  }

  if (entries.length === 0) {
    entries.push(record);
  }

  return entries;
}

function getSubCdrEntries(record: GrandstreamCdrRecord): CdrEntry[] {
  return Object.keys(record)
    .filter((key) => /^sub_cdr_\d+$/.test(key))
    .sort((a, b) => {
      return (
        Number(a.replace("sub_cdr_", "")) - Number(b.replace("sub_cdr_", ""))
      );
    })
    .map((key) => record[key])
    .filter(
      (value): value is CdrEntry =>
        Boolean(value) && typeof value === "object" && !Array.isArray(value),
    );
}

function uniqueValues(values: Array<string | null>): string[] {
  return [...new Set(values.filter((v): v is string => Boolean(v)))];
}

function getLatestDate(dates: Array<Date | null>): Date | null {
  const valid = dates.filter((date): date is Date => date !== null);
  if (valid.length === 0) {
    return null;
  }
  return new Date(Math.max(...valid.map((date) => date.getTime())));
}

function getEarliestDate(dates: Array<Date | null>): Date | null {
  const valid = dates.filter((date): date is Date => date !== null);
  if (valid.length === 0) {
    return null;
  }
  return new Date(Math.min(...valid.map((date) => date.getTime())));
}

function resolveDisposition(entries: CdrEntry[]): {
  disposition: string;
  ambiguous: boolean;
} {
  const validEntries = entries.filter(
    (entry) => normalizeDisposition(entry.disposition) !== "",
  );
  if (validEntries.length === 0) {
    return { disposition: "", ambiguous: false };
  }

  const answeredEntries = validEntries.filter(
    (entry) => normalizeDisposition(entry.disposition) === "ANSWERED",
  );
  if (answeredEntries.length > 0) {
    const answeredWithTalk = answeredEntries.some(
      (entry) => (parseSeconds(entry.billsec) ?? 0) > 0,
    );
    const otherEntries = validEntries.filter(
      (entry) => normalizeDisposition(entry.disposition) !== "ANSWERED",
    );
    const safeOtherBranches = otherEntries.every((entry) => {
      const disposition = normalizeDisposition(entry.disposition);
      const reason = String(entry.reason ?? "").toLowerCase();
      return (
        (disposition === "NO_ANSWER" || disposition === "NOANSWER") &&
        reason.includes("answer-elsewhere")
      );
    });
    if (answeredWithTalk && safeOtherBranches) {
      return { disposition: "ANSWERED", ambiguous: false };
    }
    return { disposition: "", ambiguous: true };
  }

  const values = uniqueValues(
    validEntries.map((entry) => normalizeDisposition(entry.disposition)),
  );
  if (values.length === 1) {
    return { disposition: values[0], ambiguous: false };
  }

  return { disposition: "", ambiguous: true };
}

export function normalizeCdrRecord(
  record: GrandstreamCdrRecord,
): NormalizedCdr | null {
  const main = record.main_cdr ?? record;
  const entries = getCdrEntries(record);
  const subs = getSubCdrEntries(record);
  const caller = nonEmpty(main.src) ?? nonEmpty(subs[0]?.src) ?? "";
  const callee = nonEmpty(main.dst) ?? nonEmpty(subs[0]?.dst) ?? "";
  if (!caller || !callee) {
    return null;
  }
  const uniqueIds = uniqueValues(
    entries.map((entry) => nonEmpty(entry.uniqueid)),
  );
  const sessions = uniqueValues(
    entries.map((entry) => nonEmpty(entry.session)),
  );
  const dispositions = resolveDisposition(subs.length > 0 ? subs : entries);
  const answeredLegs = subs.filter(
    (entry) =>
      normalizeDisposition(entry.disposition) === "ANSWERED" &&
      (parseSeconds(entry.billsec) ?? 0) > 0,
  );
  const selectedLeg = answeredLegs.length === 1 ? answeredLegs[0] : null;
  const startedAt =
    parsePbxDate(main.start) ??
    getEarliestDate(entries.map((entry) => parsePbxDate(entry.start)));
  const endedAt =
    getLatestDate(subs.map((entry) => parsePbxDate(entry.end))) ??
    parsePbxDate(main.end);
  const elapsedSeconds =
    startedAt && endedAt
      ? Math.max(
          0,
          Math.floor((endedAt.getTime() - startedAt.getTime()) / 1000),
        )
      : null;
  const subDurations = subs
    .map((entry) => parseSeconds(entry.duration))
    .filter((value): value is number => value !== null);

  const mainDuration = parseSeconds(main.duration);
  const durationSeconds =
    elapsedSeconds ??
    mainDuration ??
    (selectedLeg
      ? parseSeconds(selectedLeg.duration)
      : subs.length === 1
        ? (subDurations[0] ?? null)
        : null);

  const subTalkValues = subs
    .map((entry) => parseSeconds(entry.billsec))
    .filter((value): value is number => value !== null);
  const talkSeconds = selectedLeg
    ? parseSeconds(selectedLeg.billsec)
    : subTalkValues.length > 0
      ? Math.max(...subTalkValues)
      : parseSeconds(main.billsec);

  return {
    cdrId: nonEmpty(record.cdr),
    uniqueid: uniqueIds.length === 1 ? uniqueIds[0] : null,
    session: sessions.length === 1 ? sessions[0] : null,
    caller,
    callee,
    startedAt,
    endedAt,
    disposition: dispositions.disposition,
    durationSeconds,
    talkSeconds,
    ambiguous:
      dispositions.ambiguous ||
      uniqueIds.length > 1 ||
      sessions.length > 1 ||
      answeredLegs.length > 1,
  };
}

function resolveFinalStatus(
  disposition: string,
): "ENDED" | "NO_ANSWER" | "FAILED" | null {
  switch (disposition) {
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

function matchesParties(call: UnfinishedCall, record: NormalizedCdr): boolean {
  return call.caller === record.caller && call.callee === record.callee;
}

function matchesStartTime(
  call: UnfinishedCall,
  record: NormalizedCdr,
): boolean {
  if (!record.startedAt) {
    return false;
  }
  const expected = call.initiatedAt ?? call.requestedAt;
  const difference = Math.abs(expected.getTime() - record.startedAt.getTime());
  return difference <= MATCH_WINDOW_MS;
}

function matchesProviderId(
  call: UnfinishedCall,
  record: NormalizedCdr,
): boolean {
  if (!call.providerCallId) {
    return true;
  }
  return call.providerCallId === record.uniqueid;
}

function findMatchingRecords(
  call: UnfinishedCall,
  records: NormalizedCdr[],
): NormalizedCdr[] {
  return records.filter((record) => {
    if (record.ambiguous) {
      return false;
    }
    if (!record.uniqueid) {
      return false;
    }
    if (!matchesParties(call, record)) {
      return false;
    }
    if (!matchesStartTime(call, record)) {
      return false;
    }
    return matchesProviderId(call, record);
  });
}

export class GrandstreamCdrService {
  private readonly usedCdrIds = new Set<string>();
  constructor(
    private readonly dryRun = process.env.GRANDSTREAM_CDR_DRY_RUN !== "false",
  ) {}

  resetAudit(): void {
    this.usedCdrIds.clear();
  }

  async reconcileCall(
    call: UnfinishedCall,
    records: GrandstreamCdrRecord[],
  ): Promise<ReconcileResult> {
    if (!call.pbxServerId || !call.providerCallId) return "SKIPPED";
    if (
      !ACTIVE_STATUSES.includes(call.status as (typeof ACTIVE_STATUSES)[number])
    ) {
      return "SKIPPED";
    }

    const normalized = records
      .map(normalizeCdrRecord)
      .filter((record): record is NormalizedCdr => record !== null);
    const matches = findMatchingRecords(call, normalized);
    if (matches.length === 0) {
      const identityMatches = normalized.filter(
        (record) => record.uniqueid === call.providerCallId,
      );
      console.info("[Grandstream CDR] Match diagnostics", {
        callId: call.id,
        pbxServerId: call.pbxServerId,
        identityMatches: identityMatches.length,
        candidates: identityMatches.map((record) => ({
          cdrId: record.cdrId,
          ambiguous: record.ambiguous,
          partiesMatch: matchesParties(call, record),
          timeMatch: matchesStartTime(call, record),
        })),
      });
      return "NO_MATCH";
    }

    if (matches.length !== 1) {
      console.warn("[Grandstream CDR] Ambiguous matches", {
        callId: call.id,
        matches: matches.length,
      });

      return "AMBIGUOUS";
    }

    const record = matches[0];
    if (
      !record.uniqueid ||
      record.uniqueid !== call.providerCallId ||
      !record.startedAt ||
      !record.endedAt
    ) {
      return "SKIPPED";
    }

    if (this.usedCdrIds.has(record.uniqueid)) {
      return "AMBIGUOUS";
    }

    const finalStatus = resolveFinalStatus(record.disposition);

    if (
      !finalStatus ||
      (call.status === "ANSWERED" && finalStatus !== "ENDED")
    ) {
      return "SKIPPED";
    }

    if (record.endedAt.getTime() < record.startedAt.getTime()) {
      return "SKIPPED";
    }

    if (
      record.durationSeconds !== null &&
      record.talkSeconds !== null &&
      record.talkSeconds > record.durationSeconds
    ) {
      return "SKIPPED";
    }

    const elapsedSeconds = Math.floor(
      (record.endedAt.getTime() - record.startedAt.getTime()) / 1000,
    );
    const durationSeconds = record.durationSeconds ?? elapsedSeconds;
    const talkSeconds =
      record.talkSeconds ?? (finalStatus === "ENDED" ? null : 0);
    const existingOwner = await prisma.pbxCall.findFirst({
      where: {
        provider: "GRANDSTREAM",
        pbxServerId: call.pbxServerId,
        providerCallId: record.uniqueid,
        id: {
          not: call.id,
        },
      },
      select: {
        id: true,
      },
    });

    if (existingOwner) {
      console.warn("[Grandstream CDR] Already owned", {
        callId: call.id,
        ownerId: existingOwner.id,
        uniqueid: record.uniqueid,
      });

      return "AMBIGUOUS";
    }

    const update = {
      status: finalStatus,
      providerCallId: record.uniqueid,
      endedAt: record.endedAt,
      durationSeconds,
      talkSeconds,
      ...(finalStatus === "ENDED" ? {} : { hangupCause: record.disposition }),
    };

    if (this.dryRun) {
      this.usedCdrIds.add(record.uniqueid);

      console.log("[Grandstream CDR] DRY RUN", {
        callId: call.id,
        cdrId: record.cdrId,
        session: record.session,
        previousProviderCallId: call.providerCallId,
        recoveredProviderCallId: record.uniqueid,
        update,
      });

      return "DRY_RUN";
    }

    const result = await prisma.pbxCall.updateMany({
      where: {
        id: call.id,
        pbxServerId: call.pbxServerId,
        organizationId: call.organizationId,
        updatedAt: call.updatedAt,
        provider: "GRANDSTREAM",
        providerCallId: call.providerCallId,
        status: {
          in: [...ACTIVE_STATUSES],
        },
        initiatedAt: call.initiatedAt,
      },
      data: update,
    });

    if (result.count === 0) {
      return "SKIPPED";
    }

    this.usedCdrIds.add(record.uniqueid);
    console.log("[Grandstream CDR] Call recovered", {
      callId: call.id,
      cdrId: record.cdrId,
      providerCallId: record.uniqueid,
      status: finalStatus,
      durationSeconds,
      talkSeconds,
    });

    return "UPDATED";
  }
}
