import { incomingCallDispatcher } from "../push-notifications/incoming-call-push.instance";
import type { PrismaClient } from "../../../generated/prisma/client";
import type { PbxEventContext } from "./grandstream-connection-manager";
import type { GrandstreamCallEvent } from "./grandstream.events.types";
import { GrandstreamEventCorrelation } from "./grandstream-event-correlation";
import { GrandstreamOrganizationResolver } from "./grandstream-organization-resolver";
import { ScopedCallState } from "./grandstream-scoped-call-state";

type DeviceState = {
  correlation: GrandstreamEventCorrelation;
  calls: Map<string, ScopedCallState>;
};
type Timer = ReturnType<typeof setTimeout>;
const TTL = 86_400_000;
const ACTIVE = ["REQUESTED", "INITIATED", "RINGING", "ANSWERED"] as const;

export class GrandstreamScopedCallTracker {
  private readonly devices = new Map<string, DeviceState>();
  private readonly queues = new Map<string, Promise<void>>();
  private readonly timers = new Map<ScopedCallState, Timer>();
  private readonly pushes = new Map<ScopedCallState, Set<string>>();
  private readonly resolver: GrandstreamOrganizationResolver;
  private stopped = false;
  private generation = 0;

  constructor(private readonly prisma: PrismaClient) {
    this.resolver = new GrandstreamOrganizationResolver(prisma);
  }

  stop(): void {
    this.stopped = true;
    this.generation++;
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    this.devices.clear();
    this.pushes.clear();
  }

  start(): void {
    this.stopped = false;
  }

  private live(generation: number): boolean {
    return !this.stopped && this.generation === generation;
  }

  private enqueue(id: string, work: () => Promise<void>): Promise<void> {
    const task = (this.queues.get(id) ?? Promise.resolve())
      .catch(() => {})
      .then(work);
    this.queues.set(id, task);
    return task.finally(() => {
      if (this.queues.get(id) === task) this.queues.delete(id);
    });
  }

  handleEvent(
    context: PbxEventContext,
    event: GrandstreamCallEvent,
  ): Promise<void> {
    if (this.stopped) return Promise.resolve();
    const generation = this.generation;
    return this.enqueue(context.pbxServerId, () =>
      this.process(context, event, generation),
    );
  }

  private cancelTimer(state: ScopedCallState): void {
    const timer = this.timers.get(state);
    if (timer !== undefined) clearTimeout(timer);
    this.timers.delete(state);
  }

  private async process(
    context: PbxEventContext,
    event: GrandstreamCallEvent,
    generation: number,
  ): Promise<void> {
    if (!this.live(generation)) return;
    const pbxServerId = context.pbxServerId;
    let device = this.devices.get(pbxServerId);
    if (!device) {
      device = {
        correlation: new GrandstreamEventCorrelation(TTL),
        calls: new Map(),
      };
      this.devices.set(pbxServerId, device);
    }
    const evidence = device.correlation.observe(event);
    if (!evidence) return;
    const root = evidence.rootLinkedId;
    for (const [key, value] of device.calls) {
      if (Date.now() - value.touchedAt > TTL) {
        this.cancelTimer(value);
        this.pushes.delete(value);
        device.calls.delete(key);
      }
    }
    let state = device.calls.get(root);
    if (!state) {
      if (device.calls.size >= 5000) {
        console.warn("[Scoped Tracker] Capacity reached", { pbxServerId });
        return;
      }
      state = new ScopedCallState(root);
      device.calls.set(root, state);
    }
    state.observe(event, evidence);
    if (state.terminalAt !== null || state.conflict || !state.canFinalize)
      this.cancelTimer(state);
    if (state.terminalAt !== null) return;
    if (
      !state.caller ||
      !state.callee ||
      state.conflict ||
      state.direction === "UNKNOWN"
    )
      return;

    const agents = await this.prisma.sipAgentExtension.findMany({
      where: {
        extension: { in: [...evidence.extensions] },
        enabled: true,
        sipConnection: { pbxServerId },
      },
      select: { extension: true },
    });
    if (!this.live(generation)) return;
    const owner = await this.resolver.resolve(pbxServerId, {
      agentExtensions: [...new Set(agents.map((a) => a.extension))],
      trunkNames: [...evidence.trunkNames],
      groupExtensions: [...evidence.groupCandidates],
    });
    if (!this.live(generation)) return;
    if (owner.status !== "RESOLVED") {
      this.cancelTimer(state);
      console.warn("[Scoped Tracker] Ownership rejected", {
        pbxServerId,
        root,
        status: owner.status,
      });
      return;
    }
    const organizationId = owner.organizationId;
    const where = {
      pbxServerId_provider_providerCallId: {
        pbxServerId,
        provider: "GRANDSTREAM" as const,
        providerCallId: root,
      },
    };
    let row = await this.prisma.pbxCall.findUnique({ where });
    if (!this.live(generation)) return;
    if (!row) {
      const legacy = await this.prisma.pbxCall.findUnique({
        where: {
          provider_providerCallId: {
            provider: "GRANDSTREAM",
            providerCallId: root,
          },
        },
      });
      if (!this.live(generation)) return;
      if (legacy) {
        console.warn("[Scoped Tracker] Legacy identity collision", {
          pbxServerId,
          root,
          existingPbxServerId: legacy.pbxServerId,
        });
        return;
      }
      if (event.action === "delete" || event.chantype === "bridge") return;
      try {
        row = await this.prisma.pbxCall.create({
          data: {
            pbxServerId,
            organizationId,
            provider: "GRANDSTREAM",
            providerCallId: root,
            origin: "PBX",
            caller: state.caller,
            callee: state.callee,
            direction: state.direction,
            status: "INITIATED",
            initiatedAt: new Date(state.firstSeenAt),
            requestedAt: new Date(state.firstSeenAt),
          },
        });
      } catch (error) {
        if ((error as { code?: string } | null)?.code !== "P2002") throw error;
        if (!this.live(generation)) return;
        row = await this.prisma.pbxCall.findUnique({ where });
        if (!row) {
          console.warn("[Scoped Tracker] Concurrent identity collision", {
            pbxServerId,
            root,
          });
          return;
        }
      }
    }
    if (!this.live(generation)) return;
    if (!ACTIVE.some((status) => status === row!.status)) {
      state.terminalAt = Date.now();
      this.cancelTimer(state);
      this.pushes.delete(state);
      return;
    }
    if (
      row.organizationId !== organizationId ||
      row.caller !== state.caller ||
      row.callee !== state.callee ||
      (row.direction !== "UNKNOWN" && row.direction !== state.direction)
    ) {
      state.conflict = true;
      this.cancelTimer(state);
      return;
    }
    const scope = {
      id: row.id,
      pbxServerId,
      organizationId,
      providerCallId: root,
    };
    if (row.direction === "UNKNOWN") {
      await this.prisma.pbxCall.updateMany({
        where: { ...scope, direction: "UNKNOWN", status: { in: [...ACTIVE] } },
        data: { direction: state.direction },
      });
      if (!this.live(generation)) return;
    }
    if (state.ringing && ["REQUESTED", "INITIATED"].includes(row.status)) {
      await this.prisma.pbxCall.updateMany({
        where: { ...scope, status: { in: ["REQUESTED", "INITIATED"] } },
        data: { status: "RINGING", ringingAt: new Date() },
      });
      if (!this.live(generation)) return;
    }
    if (
      state.answered &&
      row.status !== "ANSWERED" &&
      ["INTERNAL", "INBOUND"].includes(state.direction)
    ) {
      await this.prisma.pbxCall.updateMany({
        where: {
          ...scope,
          status: {
            in: ["REQUESTED", "INITIATED", "RINGING"],
          },
        },
        data: {
          status: "ANSWERED",
          answeredAt: new Date(),
        },
      });
      if (!this.live(generation)) return;
    }

    if (state.canFinalize && !this.timers.has(state)) {
      const expected = state;
      const endedAt = new Date();
      const timer = setTimeout(() => {
        void this.enqueue(pbxServerId, async () => {
          if (this.timers.get(expected) !== timer) return;
          this.timers.delete(expected);
          if (
            !this.live(generation) ||
            !expected.canFinalize ||
            expected.conflict ||
            expected.terminalAt !== null ||
            device.calls.get(root) !== expected
          )
            return;
          const current = await this.prisma.pbxCall.findUnique({ where });
          if (
            !this.live(generation) ||
            !current ||
            current.id !== scope.id ||
            current.organizationId !== organizationId ||
            current.caller !== expected.caller ||
            current.callee !== expected.callee ||
            current.direction !== expected.direction ||
            !["INTERNAL", "INBOUND"].includes(current.direction) ||
            current.status !== "ANSWERED" ||
            !current.answeredAt
          )
            return;
          const start = current.initiatedAt ?? current.requestedAt;
          if (endedAt < start || endedAt < current.answeredAt) return;
          const seconds = (from: Date) =>
            Math.max(
              0,
              Math.floor((endedAt.getTime() - from.getTime()) / 1000),
            );
          const result = await this.prisma.pbxCall.updateMany({
            where: {
              ...scope,
              status: "ANSWERED",
              updatedAt: current.updatedAt,
            },
            data: {
              status: "ENDED",
              endedAt,
              durationSeconds: seconds(start),
              talkSeconds: seconds(current.answeredAt),
            },
          });
          if (result.count === 1 && this.live(generation)) {
            expected.terminalAt = endedAt.getTime();
            this.pushes.delete(expected);
          }
        }).catch((error) =>
          console.error("[Scoped Tracker] Finalization failed", {
            pbxServerId,
            root,
            error,
          }),
        );
      }, 3000);
      this.timers.set(state, timer);
    }

    if (process.env.FIREBASE_CALL_PUSH_ENABLED !== "true") return;
    const extension = /^PJSIP\/(\d+)-[0-9a-f]+$/i.exec(
      event.channel ?? "",
    )?.[1];
    if (state.answered || state.canFinalize || row.status === "ANSWERED") {
      await incomingCallDispatcher.cancel(row.id);
      return;
    }
    if (extension && event.action === "delete") {
      await incomingCallDispatcher.cancel(row.id, extension);
      return;
    }
    if (
      !extension ||
      event.state !== "Ringing" ||
      event.chantype === "bridge" ||
      event.action === "delete" ||
      event.uniqueid === root ||
      !["INBOUND", "INTERNAL"].includes(state.direction) ||
      (state.direction === "INTERNAL" && extension !== state.callee)
    )
      return;
    const targets = await this.prisma.sipAgentExtension.findMany({
      where: {
        organizationId,
        extension,
        enabled: true,
        sipConnection: { pbxServerId, organizationId },
        user: { organizationId, status: "ACTIVE" },
      },
      select: { userId: true },
      take: 2,
    });
    if (!this.live(generation) || targets.length !== 1) return;
    const userId = targets[0].userId;
    const key = JSON.stringify([row.id, extension, userId]);
    let sent = this.pushes.get(state);
    if (!sent) {
      sent = new Set();
      this.pushes.set(state, sent);
    }
    if (sent.has(key)) return;
    sent.add(key);
    try {
      await incomingCallDispatcher.ring({
        id: row.id,
        organizationId,
        pbxServerId,
        caller: state.caller,
        callee: state.callee,
        extension,
        userId,
        expiresAt: Date.now() + 30000,
      });
    } catch (error) {
      sent.delete(key);
      throw error;
    }
  }
}
