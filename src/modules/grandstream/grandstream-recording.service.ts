import prisma from "../../../shared/prisma";
import { createPbxClient } from "./grandstream-client.factory";
import { GrandstreamRecapiClient } from "./grandstream-recapi.client";

export interface RecordingListOptions {
  page: number;
  limit: number;
  status?: "PENDING" | "AVAILABLE" | "MISSING" | "FAILED";
}

export class RecordingBusyError extends Error {
  constructor() {
    super("PBX recording download already in progress");
  }
}

export class GrandstreamRecordingService {
  private readonly activeDownloads = new Set<string>();

  async listRecordings(organizationId: string, options: RecordingListOptions) {
    const { page, limit, status } = options;
    const where = {
      organizationId,
      provider: "GRANDSTREAM",
      ...(status ? { status } : {}),
    };
    const [total, recordings] = await prisma.$transaction([
      prisma.pbxCallRecording.count({ where }),
      prisma.pbxCallRecording.findMany({
        where,
        select: {
          id: true,
          pbxCallId: true,
          cdrId: true,
          fileName: true,
          durationSeconds: true,
          status: true,
          recordedAt: true,
          createdAt: true,
          call: {
            select: {
              id: true,
              providerCallId: true,
              caller: true,
              callee: true,
              status: true,
              requestedAt: true,
            },
          },
        },
        orderBy: [
          { recordedAt: "desc" },
          { createdAt: "desc" },
          { id: "desc" },
        ],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return {
      recordings,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async getRecording(organizationId: string, recordingId: string) {
    return prisma.pbxCallRecording.findFirst({
      where: { id: recordingId, organizationId, provider: "GRANDSTREAM" },
      select: {
        id: true,
        pbxCallId: true,
        cdrId: true,
        fileName: true,
        mimeType: true,
        durationSeconds: true,
        fileSizeBytes: true,
        status: true,
        recordedAt: true,
        lastSyncedAt: true,
        createdAt: true,
        call: {
          select: {
            id: true,
            providerCallId: true,
            caller: true,
            callee: true,
            status: true,
            requestedAt: true,
            answeredAt: true,
            endedAt: true,
          },
        },
      },
    });
  }

  async getCallRecordings(organizationId: string, callId: string) {
    const call = await prisma.pbxCall.findFirst({
      where: { id: callId, organizationId, provider: "GRANDSTREAM" },
      select: {
        id: true,
        providerCallId: true,
        caller: true,
        callee: true,
        status: true,
        requestedAt: true,
      },
    });

    if (!call) return null;

    const recordings = await prisma.pbxCallRecording.findMany({
      where: { organizationId, pbxCallId: callId, provider: "GRANDSTREAM" },
      select: {
        id: true,
        cdrId: true,
        fileName: true,
        durationSeconds: true,
        status: true,
        recordedAt: true,
        createdAt: true,
      },
      orderBy: [{ recordedAt: "desc" }, { createdAt: "desc" }],
    });
    return { call, recordings, total: recordings.length };
  }

  async loadWav(organizationId: string, recordingId: string) {
    const recording = await prisma.pbxCallRecording.findFirst({
      where: {
        id: recordingId,
        organizationId,
        provider: "GRANDSTREAM",
        call: { organizationId, provider: "GRANDSTREAM" },
      },
      select: {
        id: true,
        fileName: true,
        storageKey: true,
        call: { select: { pbxServerId: true } },
      },
    });

    if (!recording) return null;

    if (!recording.fileName || !recording.storageKey) {
      throw new Error("Recording metadata is incomplete");
    }

    const expected = recording.storageKey.split("/").pop();
    if (expected !== recording.fileName) {
      throw new Error("Recording filename and storage key do not match");
    }

    const pbxServerId = recording.call.pbxServerId;
    if (!pbxServerId) throw new Error("Recording call has no PBX mapping");

    if (this.activeDownloads.has(pbxServerId)) {
      throw new RecordingBusyError();
    }

    this.activeDownloads.add(pbxServerId);
    try {
      const client = await createPbxClient(prisma, pbxServerId);
      try {
        const buffer = await new GrandstreamRecapiClient(client).downloadWav(
          recording.fileName,
        );
        return { buffer, filename: recording.fileName };
      } finally {
        await client.logout().catch(() => undefined);
      }
    } finally {
      this.activeDownloads.delete(pbxServerId);
    }
  }
}
