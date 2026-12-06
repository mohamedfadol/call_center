import { prisma } from '../../../shared/prisma';
import { AgentPresenceService } from '../../modules/agent-presence/services/agent-presence.service';
import type {
  AgentPresenceSnapshot,
  EffectivePresence,
} from '../../modules/agent-presence/agent-presence.types';

type DashboardAgent = {
  id: string;
  name: string;
  email: string;
  role: string;
  status: 'ONLINE' | 'BUSY' | 'AWAY' | 'ON_CALL' | 'OFFLINE';
  effectiveStatus: EffectivePresence;
  availability: 'AVAILABLE' | 'BUSY' | 'AWAY';
  connected: boolean;
  onCall: boolean;
  statusSince: string | null;
  open: number;
  resolved: number;
  snoozed: number;
  total: number;
  teamId: string | null;
  teamName: string | null;
};

export type DashboardOverview = {
  conversations: {
    open: number;
    resolved: number;
    snoozed: number;
    total: number;
  };
  agentStatus: {
    online: number;
    busy: number;
    offline: number;
    away: number;
    onCall: number;
    available: number;
    total: number;
  };
  agents: DashboardAgent[];
};

const AGENT_ROLES = new Set([
  'SUPER_ADMIN',
  'ADMIN',
  'SUPERVISOR',
  'AGENT',
]);

const presenceService = new AgentPresenceService();

function normalizeStatus(status: unknown): string {
  return String(status ?? '').trim().toUpperCase();
}

function isOpenStatus(status: string): boolean {
  return status === 'OPEN';
}

function isResolvedStatus(status: string): boolean {
  return status === 'RESOLVED' || status === 'CLOSED';
}

function isSnoozedStatus(status: string): boolean {
  return status === 'SNOOZED' || status === 'PENDING';
}

function toDashboardStatus(
  status: EffectivePresence,
): DashboardAgent['status'] {
  if (status === 'AVAILABLE') {
    return 'ONLINE';
  }

  return status;
}

type AgentReference = {
  id: string;
};

async function getAgentPresenceSnapshots(
  organizationId: string,
  agents: AgentReference[],
): Promise<Map<string, AgentPresenceSnapshot>> {
  const snapshots = new Map<string, AgentPresenceSnapshot>();
  const BATCH_SIZE = 25;
  for (let index = 0; index < agents.length; index += BATCH_SIZE) {
    const batch = agents.slice(index, index + BATCH_SIZE);
    const results = await Promise.all(
      batch.map(async (agent) => {
        const snapshot = await presenceService.getSnapshot({
          organizationId,
          userId: agent.id,
        });

        return {
          userId: agent.id,
          snapshot,
        };
      }),
    );

    for (const result of results) {
      snapshots.set(result.userId, result.snapshot);
    }
  }

  return snapshots;
}

function buildAgentStatusSummary(agents: DashboardAgent[]) {
  const summary = {
    online: 0,
    busy: 0,
    offline: 0,
    away: 0,
    onCall: 0,
    available: 0,
    total: agents.length,
  };

  for (const agent of agents) {
    const status = agent.effectiveStatus;
 
    if (agent.connected) {
      summary.online++;
    } else {
      summary.offline++;
    }
 
    if (status === 'BUSY' || status === 'ON_CALL') {
      summary.busy++;
    }

    if (status === 'AWAY') {
      summary.away++;
    }

    if (status === 'ON_CALL') {
      summary.onCall++;
    }

    if (status === 'AVAILABLE') {
      summary.available++;
    }
  }

  return summary;
}

export async function getDashboardOverview(
  organizationId: string,
): Promise<DashboardOverview> {
  if (!organizationId) {
    throw new Error('Organization ID is required');
  }

  const [users, conversations] = await Promise.all([
    prisma.user.findMany({
      where: {
        organizationId,
        status: 'ACTIVE',
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
      },
      orderBy: {
        name: 'asc',
      },
    }),

    prisma.conversation.findMany({
      where: {
        organizationId,
      },
      select: {
        id: true,
        status: true,
        assignedUserId: true,
      },
    }),
  ]);

  const agents = users.filter((user) => AGENT_ROLES.has(String(user.role)));
  const presenceSnapshots = await getAgentPresenceSnapshots(organizationId,agents);
  const conversationSummary = {
    open: 0,
    resolved: 0,
    snoozed: 0,
    total: conversations.length,
  };

  const agentCounters = new Map<string,{
      open: number;
      resolved: number;
      snoozed: number;
      total: number;
    }
  >();

  for (const agent of agents) {
    agentCounters.set(agent.id, {
      open: 0,
      resolved: 0,
      snoozed: 0,
      total: 0,
    });
  }

  for (const conversation of conversations) {
    const status = normalizeStatus(conversation.status);
    if (isOpenStatus(status)) {
      conversationSummary.open++;
    } else if (isResolvedStatus(status)) {
      conversationSummary.resolved++;
    } else if (isSnoozedStatus(status)) {
      conversationSummary.snoozed++;
    }

    if (!conversation.assignedUserId) {
      continue;
    }

    const counters = agentCounters.get(conversation.assignedUserId);
    if (!counters) {
      continue;
    }

    counters.total++;

    if (isOpenStatus(status)) {
      counters.open++;
    } else if (isResolvedStatus(status)) {
      counters.resolved++;
    } else if (isSnoozedStatus(status)) {
      counters.snoozed++;
    }
  }

  const agentItems: DashboardAgent[] = agents.map((agent) => {
    const counters = agentCounters.get(agent.id) ?? {
      open: 0,
      resolved: 0,
      snoozed: 0,
      total: 0,
    };

    const presence = presenceSnapshots.get(agent.id);
    if (!presence) {
      throw new Error(
        `Missing presence snapshot for agent ${agent.id}`,
      );
    }

    return {
      id: agent.id,
      name: agent.name,
      email: agent.email,
      role: String(agent.role),
      status: toDashboardStatus(presence.effectiveStatus),
      effectiveStatus: presence.effectiveStatus,
      availability: presence.availability,
      connected: presence.connected,
      onCall: presence.onCall,
      statusSince: presence.updatedAt ? presence.updatedAt.toISOString() : null,
      open: counters.open,
      resolved: counters.resolved,
      snoozed: counters.snoozed,
      total: counters.total,
      teamId: null,
      teamName: null,
    };
  });

  return {
    conversations: conversationSummary,
    agentStatus: buildAgentStatusSummary(agentItems),
    agents: agentItems,
  };
}
