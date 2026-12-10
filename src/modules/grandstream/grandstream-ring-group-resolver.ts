import type { GrandstreamCallEvent } from "./grandstream.events.types";
export interface RingGroupEvidence {
  linkedId: string;
  groupExtension: string;
  callerNumber: string;
  agentExtensions: string[];
  observedAt: number;
}

const EXTENSION_RE = /^\d{2,10}$/;
const TTL_MS = 90_000;

function normalize(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function channelExtension(channel?: string): string {
  return /^PJSIP\/([^-]+)-/.exec(channel ?? "")?.[1] ?? "";
}

export class GrandstreamRingGroupResolver {
  private readonly calls = new Map<string, RingGroupEvidence>();
  constructor(
    private readonly knownGroupExtensions: () => Promise<ReadonlySet<string>>,
  ) {}
  private cleanup(): void {
    const now = Date.now();

    for (const [id, call] of this.calls) {
      if (now - call.observedAt > TTL_MS) {
        this.calls.delete(id);
      }
    }
  }

  async observe(event: GrandstreamCallEvent): Promise<void> {
    this.cleanup();
    const linkedId = normalize(event.linkedid ?? event.uniqueid);
    if (!linkedId) return;
    const knownGroups = await this.knownGroupExtensions();
    const candidates = [
      normalize(event.dial_service),
      normalize(event.connectednum),
    ].filter((value) => EXTENSION_RE.test(value));

    const matchedGroups = [
      ...new Set(candidates.filter((value) => knownGroups.has(value))),
    ];

    const existing = this.calls.get(linkedId);
    if (matchedGroups.length > 1) {
      this.calls.delete(linkedId);
      return;
    }

    const groupExtension = matchedGroups[0] ?? existing?.groupExtension;
    if (!groupExtension) return;
    if (existing && existing.groupExtension !== groupExtension) {
      this.calls.delete(linkedId);
      return;
    }

    const callerNumber =
      normalize(event.callernum) || existing?.callerNumber || "";
    const agents = new Set(existing?.agentExtensions ?? []);
    const extension = channelExtension(event.channel);
    if (
      extension &&
      extension !== groupExtension &&
      extension !== callerNumber
    ) {
      agents.add(extension);
    }

    this.calls.set(linkedId, {
      linkedId,
      groupExtension,
      callerNumber,
      agentExtensions: [...agents],
      observedAt: Date.now(),
    });
  }

  find(input: {
    callerNumber: string;
    agentExtension: string;
  }): RingGroupEvidence | null {
    this.cleanup();
    const matches = [...this.calls.values()].filter(
      (call) =>
        call.callerNumber === input.callerNumber &&
        call.agentExtensions.includes(input.agentExtension),
    );
    return matches.length === 1 ? matches[0] : null;
  }
}
