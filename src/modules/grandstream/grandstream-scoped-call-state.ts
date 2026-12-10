import type { GrandstreamCallEvent } from "./grandstream.events.types";
import type { CorrelatedCall } from "./grandstream-event-correlation";
import type { PbxCallDirection } from "./grandstream-call-direction";
const extension = (channel?: string) =>
  /^PJSIP\/(\d+)-[0-9a-f]+$/i.exec(channel ?? "")?.[1];
const number = (value?: string | null) =>
  /^\+?\d{2,30}$/.test(value ?? "") ? value! : "";
export class ScopedCallState {
  readonly firstSeenAt = Date.now();
  caller = "";
  callee = "";
  direction: PbxCallDirection = "UNKNOWN";
  conflict = false;
  ringing = false;
  answered = false;
  touchedAt = Date.now();
  private readonly liveChannels = new Set<string>();
  private rootDeleted = false;
  private rootSeen = false;
  private uncertain = false;
  private readonly upChannels = new Set<string>();
  private rootChannel = "";
  private group = "";
  private externalCaller = "";
  private externalCallee = "";
  private readonly bridges = new Map<string, [string, string]>();
  terminalAt: number | null = null;

  get canFinalize(): boolean {
    return (
      (this.direction === "INTERNAL" || this.direction === "INBOUND") &&
      this.rootSeen &&
      this.rootDeleted &&
      !this.conflict &&
      !this.uncertain &&
      this.liveChannels.size === 0
    );
  }

  constructor(readonly root: string) {}
  observe(event: GrandstreamCallEvent, evidence: CorrelatedCall): void {
    this.touchedAt = Date.now();
    if (this.terminalAt !== null) return;
    if (event.chantype !== "bridge" && event.channel) {
      if (event.action === "delete") {
        this.liveChannels.delete(event.channel);
        this.upChannels.delete(event.channel);
        for (const [key, pair] of this.bridges)
          if (pair.includes(event.channel)) this.bridges.delete(key);
        if (event.uniqueid === this.root || event.channel === this.rootChannel)
          this.rootDeleted = true;
      } else {
        this.liveChannels.add(event.channel);
        if (event.state === "Up") this.upChannels.add(event.channel);
        else if (event.state) this.upChannels.delete(event.channel);
        if (event.uniqueid === this.root) {
          this.rootSeen = true;
          this.rootDeleted = false;
          this.rootChannel = event.channel;
        }
      }
    }

    if (evidence.inbound && evidence.outbound) {
      this.conflict = true;
      return;
    }

    if (evidence.groupCandidates.size > 1) {
      this.conflict = true;
      return;
    }

    if (
      this.group &&
      evidence.groupCandidates.size === 1 &&
      !evidence.groupCandidates.has(this.group)
    ) {
      this.uncertain = true;
      return;
    }

    if (evidence.groupCandidates.size === 1)
      this.group = [...evidence.groupCandidates][0];
    if (
      event.chantype !== "bridge" &&
      event.action !== "delete" &&
      event.uniqueid === this.root
    ) {
      const caller = evidence.inbound
        ? number(event.callernum)
        : (extension(event.channel) ?? number(event.callernum));
      const callee = number(event.connectednum);
      if (caller && !this.caller) this.caller = caller;
      if (callee && callee !== this.caller && !this.callee)
        this.callee = callee;
      if (evidence.inbound && number(event.callernum))
        this.externalCaller ||= number(event.callernum);
      if (evidence.outbound && callee) this.externalCallee ||= callee;
    }

    if (evidence.inbound) {
      this.direction = "INBOUND";
      this.caller = this.externalCaller;
      if (this.group) this.callee = this.group;
    } else if (evidence.outbound) {
      this.direction = "OUTBOUND";
      this.callee = this.externalCallee;
    } else if (
      evidence.extensions.has(this.caller) &&
      evidence.extensions.has(this.callee)
    )
      this.direction = "INTERNAL";

    if (
      event.action !== "delete" &&
      ["Ring", "Ringing"].includes(event.state ?? "")
    )
      this.ringing = true;

    if (event.chantype === "unbridge" && event.action === "delete") {
      for (const [key, pair] of this.bridges)
        if (
          key === event.bridge_id ||
          (event.channel && pair.includes(event.channel)) ||
          (event.channel1 && pair.includes(event.channel1))
        )
          this.bridges.delete(key);
    }

    if (
      event.chantype === "bridge" &&
      event.action === "add" &&
      event.channel1 &&
      event.channel2
    ) {
      const pair: [string, string] = [event.channel1, event.channel2];
      for (const ch of pair) this.liveChannels.add(ch);
      this.bridges.set(event.bridge_id || pair.slice().sort().join("|"), pair);
      const a = extension(pair[0]),
        b = extension(pair[1]);
      if (this.direction === "INTERNAL") {
        if (
          (a === this.caller && b === this.callee) ||
          (b === this.caller && a === this.callee)
        )
          this.answered = true;
        else this.uncertain = true;
      } else if (
        this.direction === "INBOUND" &&
        !pair.includes(this.rootChannel)
      ) {
        this.uncertain = true;
      }
    }

    if (this.direction === "INBOUND") {
      for (const pair of this.bridges.values()) {
        if (!pair.includes(this.rootChannel)) continue;
        const agent = pair.find((ch) => ch !== this.rootChannel);
        if (
          agent &&
          extension(agent) &&
          this.upChannels.has(agent) &&
          this.caller &&
          this.callee
        )
          this.answered = true;
      }
    }
  }
}
