import type { GrandstreamCallEvent } from "./grandstream.events.types";

export interface CorrelatedCall {
  rootLinkedId: string;
  trunkNames: Set<string>;
  extensions: Set<string>;
  groupCandidates: Set<string>;
  inbound: boolean;
  outbound: boolean;
  touchedAt: number;
}
const clean = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const extension = (v: string): string =>
  /^PJSIP\/(\d+)-[0-9a-f]+$/i.exec(v)?.[1] ?? "";

export class GrandstreamEventCorrelation {
  private calls = new Map<string, CorrelatedCall>();
  private ids = new Map<string, string>();
  private channels = new Map<string, string>();
  constructor(
    private readonly ttlMs = 300_000,
    private readonly maxCalls = 5000,
  ) {}
  observe(
    event: GrandstreamCallEvent,
    now = Date.now(),
  ): CorrelatedCall | null {
    for (const [root, call] of this.calls)
      if (now - call.touchedAt > this.ttlMs) this.calls.delete(root);
    for (const map of [this.ids, this.channels])
      for (const [key, root] of map) if (!this.calls.has(root)) map.delete(key);
    const ids = [event.uniqueid, event.uniqueid1, event.uniqueid2]
      .map(clean)
      .filter(Boolean);
    const channels = [event.channel, event.channel1, event.channel2]
      .map(clean)
      .filter(Boolean);
    const linked = clean(event.linkedid);
    const roots = new Set(
      [linked, ...ids.map((id) => this.ids.get(id) ?? "")].filter(Boolean),
    );
    if (!roots.size)
      for (const ch of channels) {
        const root = this.channels.get(ch);
        if (root) roots.add(root);
      }
    if (roots.size !== 1) return null;
    const root = [...roots][0];
    let call = this.calls.get(root);
    if (!call) {
      if (
        !linked ||
        event.action === "delete" ||
        event.chantype === "bridge" ||
        this.calls.size >= this.maxCalls
      )
        return null;
      call = {
        rootLinkedId: root,
        trunkNames: new Set(),
        extensions: new Set(),
        groupCandidates: new Set(),
        inbound: false,
        outbound: false,
        touchedAt: now,
      };
      this.calls.set(root, call);
    }
    call.touchedAt = now;
    for (const id of ids) this.ids.set(id, root);
    for (const ch of channels) {
      if (event.action === "delete" && event.chantype !== "bridge") {
        if (this.channels.get(ch) === root) this.channels.delete(ch);
      } else this.channels.set(ch, root);
      const ext = extension(ch);
      if (ext) call.extensions.add(ext);
    }
    for (const name of [event.inbound_trunk_name, event.outbound_trunk_name]
      .map(clean)
      .filter(Boolean))
      call.trunkNames.add(name);
    call.inbound ||= !!clean(event.inbound_trunk_name);
    call.outbound ||= !!clean(event.outbound_trunk_name);
    if (
      event.uniqueid === root &&
      /^ringgroup$/i.test(clean(event.dial_service)) &&
      /^\d{2,10}$/.test(clean(event.connectednum))
    )
      call.groupCandidates.add(clean(event.connectednum));
    return call;
  }
}
