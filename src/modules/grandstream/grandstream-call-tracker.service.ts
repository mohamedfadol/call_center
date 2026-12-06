import prisma from '../../../shared/prisma';
import type { GrandstreamBridgedChannel } from './grandstream.client';
import type { GrandstreamCallEvent } from './grandstream.events.types';
import { classifyCallDirection } from './grandstream-call-direction';
import { getGrandstreamInternalExtensions } from './grandstream-extension-config';
import {GrandstreamRingGroupResolver,} from './grandstream-ring-group-resolver';

type FinalStatus = 'ENDED' | 'NO_ANSWER';

interface TrackedCall {
  callId: string;
  caller: string;
  callee: string;
  linkedId: string;
  channels: Set<string>;
  activeChannels: Set<string>;
  bridgeChannels: Set<string>;
  answered: boolean;
  ended: boolean;
  finishTimer: ReturnType<typeof setTimeout> | null;
}

interface PendingCall {
  caller: string;
  callee: string | null;
  channels: Set<string>;
  activeChannels: Set<string>;
  finishTimer: ReturnType<typeof setTimeout> | null;
}

export class GrandstreamCallTrackerService {
  private readonly calls = new Map<string, TrackedCall>();
  private readonly channelToCall = new Map<string, string>();
  private readonly linkedIdToCall = new Map<string, string>();

  private readonly pending = new Map<string, PendingCall>();
  private readonly channelToPending = new Map<string, string>();

  private readonly finishGraceMs = 3000;

  readonly ringGroupResolver = new GrandstreamRingGroupResolver(async () => {
      const groups = await prisma.pbxRingGroup.findMany({
        where: {enabled: true,},
        select: {extension: true,},
      });
      return new Set(groups.map((group) => group.extension));
    });

  async restoreBridgedCall(bridge: GrandstreamBridgedChannel): Promise<boolean> {
    const { channel1, channel2, uniqueid1, uniqueid2 } = bridge;
    if (!channel1 || !channel2 || !uniqueid1 || !uniqueid2) return false;
    if (!this.isRealChannel(channel1) || !this.isRealChannel(channel2)) return false;

    const caller = bridge.callerid1 ?? this.extensionFromChannel(channel1);
    const callee = bridge.callerid2 ?? this.extensionFromChannel(channel2);
    if (!caller || !callee) return false;

    const mapped1 = this.channelToCall.get(channel1);
    const mapped2 = this.channelToCall.get(channel2);
    if (mapped1 && mapped2 && mapped1 !== mapped2) return false;

    let existing = await prisma.pbxCall.findFirst({
      where: {
        provider: 'GRANDSTREAM',
        providerCallId: { in: [uniqueid1, uniqueid2] },
        status: { in: ['REQUESTED', 'INITIATED', 'RINGING', 'ANSWERED'] },
      },
    });

    if (!existing) {
      const candidates = await prisma.pbxCall.findMany({
        where: {
          provider: 'GRANDSTREAM', origin: 'API', caller, callee,
          providerCallId: null,
          status: { in: ['REQUESTED', 'INITIATED', 'RINGING'] },
          requestedAt: { gte: new Date(Date.now() - 120000) },
        },
        orderBy: { requestedAt: 'desc' }, take: 2,
      });
      if (candidates.length === 1) {
        const claim = await prisma.pbxCall.updateMany({
          where: {
            id: candidates[0].id, providerCallId: null,
            status: { in: ['REQUESTED', 'INITIATED', 'RINGING'] },
          },
          data: { providerCallId: uniqueid1 },
        });
        if (claim.count === 1) {
          existing = await prisma.pbxCall.findUnique({ where: { id: candidates[0].id } });
        }
      }
    }

    if (!existing) {
      console.warn('[Grandstream Recovery] Active bridge has no safely matched call', {
        uniqueid1, uniqueid2, caller, callee,
      });
      return false;
    }
    if (existing.caller !== caller || existing.callee !== callee) {
      console.warn('[Grandstream Recovery] Bridge parties mismatch', { callId: existing.id });
      return false;
    }
    if ((mapped1 && mapped1 !== existing.id) || (mapped2 && mapped2 !== existing.id)) {
      return false;
    }

    const call = this.trackCall({
      callId: existing.id, caller: existing.caller, callee: existing.callee,
      linkedId: existing.providerCallId ?? uniqueid1,
    });
    this.attachChannel(call, channel1, call.linkedId);
    this.attachChannel(call, channel2, call.linkedId);
    call.bridgeChannels.add(channel1);
    call.bridgeChannels.add(channel2);
    call.answered = true;
 
    if (existing.status !== 'ANSWERED') {
      await prisma.pbxCall.updateMany({
        where: {
          id: existing.id,
          status: { in: ['REQUESTED', 'INITIATED', 'RINGING'] },
        },
        data: { status: 'ANSWERED' },
      });
    }
    console.log('[Grandstream Recovery] Restored bridged call', {
      callId: existing.id, uniqueid1, uniqueid2,
      answeredAtKnown: Boolean(existing.answeredAt),
    });
    return true;
  }

  async handleEvent(event: GrandstreamCallEvent): Promise<void> 
  {
    console.log('[Grandstream Event]', {
      action: event.action,
      chantype: event.chantype,
      channel: event.channel,
      channel1: event.channel1,
      channel2: event.channel2,
      uniqueid: event.uniqueid,
      linkedid: event.linkedid,
      callernum: event.callernum,
      connectednum: event.connectednum,
      state: event.state,
    });

    try {
      await this.ringGroupResolver.observe(event);
    } catch (error) {
      console.error(
        '[Grandstream Ring Group] Observation failed:',
        error,
      );
    }

    if (event.chantype === 'bridge') {
      await this.handleBridge(event);
      return;
    }

    await this.handleChannel(event);
  }

  private isRealChannel(channel?: string): boolean {
    return Boolean(channel && channel.startsWith('PJSIP/'));
  }

  private extensionFromChannel(channel?: string): string | null {
    if (!channel) return null;

    const match = /^PJSIP\/([^-]+)-/.exec(channel);
    return match?.[1] ?? null;
  }

  private isExtension(value?: string | null): value is string {
    return Boolean(value && /^\d{2,10}$/.test(value));
  }

  private async handleChannel(event: GrandstreamCallEvent): Promise<void> 
  {
    const channel = event.channel;
    if (!this.isRealChannel(channel) || !channel) {
      return;
    }

    if (event.action === 'delete') {
      await this.handleChannelDelete(channel);
      return;
    }

    const linkedId = event.linkedid || event.uniqueid;
    if (!linkedId) return;

    if (this.pending.has(linkedId)) {
      const pending = this.pending.get(linkedId)!;
      pending.channels.add(channel);
      pending.activeChannels.add(channel);
      this.channelToPending.set(channel, linkedId);
      const destination = event.connectednum;
      if (this.isExtension(destination) && destination !== pending.caller) {
        pending.callee = destination;
      }

      if (pending.callee) {
        await this.handleUnmatchedRoot(
          event,
          pending.caller,
          linkedId,
        );
      }

      return;
    }

    let callId = this.channelToCall.get(channel) ?? this.linkedIdToCall.get(linkedId);
    if (callId) {
      const tracked = this.calls.get(callId);
      if (tracked && !tracked.ended) {
        this.attachChannel(tracked, channel, linkedId);
        await this.handleTrackedState(tracked, event);
      }

      return;
    }

    const caller = this.extensionFromChannel(channel) ?? event.callernum;
    if (!this.isExtension(caller)) return; 
    if (event.uniqueid !== linkedId) {
      return;
    }
 
    const apiCall = await this.findMatchingApiCall(caller,linkedId);
    if (apiCall) {
      const tracked = this.trackCall({
        callId: apiCall.id,
        caller: apiCall.caller,
        callee: apiCall.callee,
        linkedId,
      });

      this.attachChannel(tracked, channel, linkedId);
      await this.handleTrackedState(tracked, event);
      return;
    } 
    await this.handleUnmatchedRoot(event, caller, linkedId);
  }

  private async findMatchingApiCall(caller: string,providerId: string) 
  {
    const candidates = await prisma.pbxCall.findMany({
      where: {
        provider: 'GRANDSTREAM',
        origin: 'API',
        caller,
        providerCallId: null,
        status: {
          in: ['REQUESTED', 'INITIATED', 'RINGING'],
        },
        requestedAt: {
          gte: new Date(Date.now() - 120000),
        },
      },
      orderBy: {
        requestedAt: 'desc',
      },
      take: 2,
    });

    if (candidates.length !== 1) {
      return null;
    }

    const call = candidates[0];
    const claimed = await prisma.pbxCall.updateMany({
      where: {
        id: call.id,
        providerCallId: null,
        status: {
          in: ['REQUESTED', 'INITIATED', 'RINGING'],
        },
      },
      data: {
        providerCallId: providerId,
      },
    });

    if (claimed.count !== 1) return null;
    console.log('[Grandstream Tracker] Matched API call:', {
      callId: call.id,
      providerCallId: providerId,
    });

    return call;
  }


  private async handleUnmatchedRoot(
    event: GrandstreamCallEvent,
    caller: string,
    linkedId: string,
  ): Promise<void> {
    const channel = event.channel;

    if (!channel) {
      return;
    }

    let pending = this.pending.get(linkedId);
    if (!pending) {
      pending = {
        caller,
        callee: null,
        channels: new Set<string>(),
        activeChannels: new Set<string>(),
        finishTimer: null,
      };

      this.pending.set(linkedId, pending);
    }

    pending.channels.add(channel);
    pending.activeChannels.add(channel);
    this.channelToPending.set(channel, linkedId);

    if (pending.finishTimer) {
      clearTimeout(pending.finishTimer);
      pending.finishTimer = null;
    }

    const destination = event.connectednum;
    if (this.isExtension(destination) && destination !== caller) {
      pending.callee = destination;
    }

    if (!pending.callee) {
      return;
    }

    const direction = classifyCallDirection(
      pending.caller,
      pending.callee,
      getGrandstreamInternalExtensions(),
    );

    const organizationId = process.env.GRANDSTREAM_ORGANIZATION_ID?.trim();
    if (!organizationId) {
      console.error('[Grandstream Tracker] Missing GRANDSTREAM_ORGANIZATION_ID',{ linkedId },);
      return;
    }

    const organization = await prisma.organization.findUnique({
      where: {
        id: organizationId,
      },
      select: {
        id: true,
      },
    });

    if (!organization) {
      console.error('[Grandstream Tracker] Organization not found',{ organizationId },);
      return;
    }

    const where = {
      provider_providerCallId: {
        provider: 'GRANDSTREAM',
        providerCallId: linkedId,
      },
    };

    const existing = await prisma.pbxCall.findUnique({where,});
    if (existing && existing.organizationId !== organizationId) {
      console.error(
        '[Grandstream Tracker] Organization mismatch',
        {
          linkedId,
          callId: existing.id,
        },
      );
      return;
    }

    const call = await prisma.pbxCall.upsert({
      where,
      create: {
        provider: 'GRANDSTREAM',
        origin: 'PBX',
        caller: pending.caller,
        callee: pending.callee,
        direction,
        providerCallId: linkedId,
        status: 'INITIATED',
        initiatedAt: new Date(),

        organization: {
          connect: {
            id: organizationId,
          },
        },
      },
      update: {},
    });

    if (call.organizationId !== organizationId) {
      console.error(
        '[Grandstream Tracker] Unexpected organization mismatch',
        {
          linkedId,
          callId: call.id,
        },
      );
      return;
    }

    const tracked = this.trackCall({
      callId: call.id,
      caller: call.caller,
      callee: call.callee,
      linkedId,
    });

    for (const pendingChannel of pending.channels) {
      this.attachChannel(
        tracked,
        pendingChannel,
        linkedId,
      );
    }

    this.cleanupPending(linkedId);

    console.log('[Grandstream Tracker] PBX call tracked', {
      callId: call.id,
      organizationId: call.organizationId,
      caller: call.caller,
      callee: call.callee,
      direction: call.direction,
      providerCallId: linkedId,
    });

    await this.handleTrackedState(tracked, event);
  }


  private trackCall(input: {
    callId: string;
    caller: string;
    callee: string;
    linkedId: string;
  }): TrackedCall {
    const existing = this.calls.get(input.callId);
    if (existing) return existing;
    const tracked: TrackedCall = {
      ...input,
      channels: new Set(),
      activeChannels: new Set(),
      bridgeChannels: new Set(),
      answered: false,
      ended: false,
      finishTimer: null,
    };

    this.calls.set(input.callId, tracked);
    this.linkedIdToCall.set(input.linkedId, input.callId);
    return tracked;
  }

  private attachChannel(call: TrackedCall,channel: string,linkedId: string): void 
  {
    call.channels.add(channel);
    call.activeChannels.add(channel);
    this.channelToCall.set(channel, call.callId);
    this.linkedIdToCall.set(linkedId, call.callId);
    this.cancelFinish(call);
  }

  private async handleTrackedState(call: TrackedCall,event: GrandstreamCallEvent): Promise<void> 
  {
    if (call.ended) return;
    const channelExtension = this.extensionFromChannel(event.channel);
    if (event.state === 'Ringing' || event.state === 'Ring') {
      if (channelExtension === call.caller || channelExtension === call.callee) {
        await this.updateStatus(call.callId, 'RINGING');
      }
    }
 
  }

  private async handleChannelDelete(channel: string): Promise<void> 
  {
    const callId = this.channelToCall.get(channel);
    if (callId) {
      const call = this.calls.get(callId);
      if (!call || call.ended) return;
      call.activeChannels.delete(channel);
      this.scheduleFinish(call);
      return;
    }

    const linkedId = this.channelToPending.get(channel);
    if (!linkedId) return;
    const pending = this.pending.get(linkedId);
    if (!pending) return;
    pending.activeChannels.delete(channel);

    if (pending.activeChannels.size === 0) {
      this.schedulePendingCleanup(linkedId);
    }
  }

  private async handleBridge(
    event: GrandstreamCallEvent,
  ): Promise<void> {
    const channel1 = event.channel1 ?? event.channel;
    const channel2 = event.channel2;

    if (!channel1 || !channel2) return;

    const id1 = this.channelToCall.get(channel1);
    const id2 = this.channelToCall.get(channel2);

    if (id1 && id2 && id1 !== id2) {
      console.warn('[Grandstream Tracker] Conflicting bridge mapping',{ id1, id2 },);
      return;
    }

    const callId = id1 ?? id2;
    if (!callId) return;
    const call = this.calls.get(callId);
    if (!call || call.ended) return;
    if (event.action === 'add') {
      const correctParties = (event.callerid1 === call.caller && event.callerid2 === call.callee) || (event.callerid1 === call.callee && event.callerid2 === call.caller);
      if (!correctParties) return;
      this.attachChannel(
        call,
        channel1,
        call.linkedId,
      );

      this.attachChannel(
        call,
        channel2,
        call.linkedId,
      );

      call.bridgeChannels.add(channel1);
      call.bridgeChannels.add(channel2);
      await this.updateStatus(call.callId, 'ANSWERED');
      call.answered = true;
      return;
    }

    if (
      event.action === 'delete' && 
      call.answered &&
      call.bridgeChannels.has(channel1) &&
      call.bridgeChannels.has(channel2)
    ) {
      await this.finishCall(call, 'ENDED');
    }
  }

  private scheduleFinish(call: TrackedCall): void {
    if (call.ended || call.finishTimer) return;
    if (call.activeChannels.size > 0) return;

    call.finishTimer = setTimeout(() => {
      call.finishTimer = null;

      if (call.ended || call.activeChannels.size > 0) {
        return;
      }

      void this.finishCall(
        call,
        call.answered ? 'ENDED' : 'NO_ANSWER',
      ).catch((error) => {
        console.error(
          '[Grandstream Tracker] Finish failed:',
          error,
        );
      });
    }, this.finishGraceMs);
  }

  private cancelFinish(call: TrackedCall): void {
    if (call.finishTimer) {
      clearTimeout(call.finishTimer);
      call.finishTimer = null;
    }
  }

  private schedulePendingCleanup(
    linkedId: string,
  ): void {
    const pending = this.pending.get(linkedId);
    if (!pending || pending.finishTimer) return;
    pending.finishTimer = setTimeout(() => {
      const latest = this.pending.get(linkedId);
      if (!latest) return;
      latest.finishTimer = null;
      if (latest.activeChannels.size === 0) {
        console.warn(
          '[Grandstream Tracker] Unresolved PBX call:',
          {
            linkedId,
            caller: latest.caller,
            reason: 'Destination extension unknown',
          },
        );

        this.cleanupPending(linkedId);
      }
    }, this.finishGraceMs);
  }

  private cleanupPending(linkedId: string): void {
    const pending = this.pending.get(linkedId);
    if (!pending) return;
    if (pending.finishTimer) {
      clearTimeout(pending.finishTimer);
    }

    for (const channel of pending.channels) {
      if (this.channelToPending.get(channel) === linkedId) {
        this.channelToPending.delete(channel);
      }
    }

    this.pending.delete(linkedId);
  }

  private calculateSeconds(start: Date | null,end: Date): number | null {
    if (!start) return null;
    return Math.max(0, Math.round((end.getTime() - start.getTime()) / 1000));
  }

  private async finishCall(
    call: TrackedCall,
    status: FinalStatus,
  ): Promise<void> {
    if (call.ended) return;
    this.cancelFinish(call);
    const existing = await prisma.pbxCall.findUnique({
      where: { id: call.callId },
      select: {
        id: true,
        status: true,
        requestedAt: true,
        initiatedAt: true,
        answeredAt: true,
        endedAt: true,
      },
    });

    if (!existing) {
      console.warn(
        '[Grandstream Tracker] Call not found:',
        call.callId,
      );
      return;
    }

    const finalStatuses = ['ENDED','NO_ANSWER','FAILED','CANCELLED'];
    if (finalStatuses.includes(existing.status)) {
      call.ended = true;
      this.cleanup(call);
      return;
    }

    if (status === 'ENDED' && existing.status !== 'ANSWERED') {
      console.warn(
        '[Grandstream Tracker] Cannot end unanswered call:',
        call.callId,
      );
      return;
    }

    const endedAt = new Date();
    const durationSeconds = this.calculateSeconds(
      existing.initiatedAt ?? existing.requestedAt,
      endedAt,
    );

    const talkSeconds = this.calculateSeconds(
      existing.answeredAt,
      endedAt,
    );

    const allowedStatuses = status === 'ENDED' ? (['ANSWERED'] as const) : (['REQUESTED', 'INITIATED', 'RINGING'] as const);
    const result = await prisma.pbxCall.updateMany({
      where: {
        id: call.callId,
        status: {
          in: [...allowedStatuses],
        },
      },
      data: {
        status,
        endedAt,
        durationSeconds,
        talkSeconds,
      },
    });

    if (result.count === 0) {
      console.warn(
        '[Grandstream Tracker] Call finalization skipped:',
        {
          callId: call.callId,
          status,
        },
      );
      return;
    }

    call.ended = true;
    this.cleanup(call);
    console.log('[Grandstream Tracker] Call completed:', {
      callId: call.callId,
      status,
      durationSeconds,
      talkSeconds,
    });
  }

  private async updateStatus(callId: string,status: 'RINGING' | 'ANSWERED' | FinalStatus,): Promise<void> 
  {
    const allowed = {
      RINGING: ['REQUESTED', 'INITIATED'],
      ANSWERED: ['REQUESTED', 'INITIATED', 'RINGING'],
      ENDED: ['ANSWERED'],
      NO_ANSWER: ['REQUESTED', 'INITIATED', 'RINGING'],
    } as const;

    const now = new Date();
    const updated = await prisma.pbxCall.updateMany({
      where: {
        id: callId,
        status: {
          in: [...allowed[status]],
        },
      },
      data: {
        status,
        ...(status === 'RINGING' ? { ringingAt: now } : {}),
        ...(status === 'ANSWERED' ? { answeredAt: now } : {}),
        ...(status === 'ENDED' || status === 'NO_ANSWER' ? { endedAt: now } : {}),
      },
    });

    if (updated.count === 1) {
      console.log('[Grandstream Tracker] Status changed:',{ callId, status },);
    }
  }

  private cleanup(call: TrackedCall): void {
    for (const channel of call.channels) {
      if (this.channelToCall.get(channel) === call.callId) {
        this.channelToCall.delete(channel);
      }
    }

    for (const [linkedId, callId] of this.linkedIdToCall) {
      if (callId === call.callId) {
        this.linkedIdToCall.delete(linkedId);
      }
    }

    this.calls.delete(call.callId);
  }
}
