import prisma from '../../../../shared/prisma';
import type {
  AgentIdentity,
  Availability,
} from '../agent-presence.types';

export class AgentPresenceRepository {
  async getPreference(identity: AgentIdentity) {
    return prisma.agentPresence.findUnique({
      where: {
        organizationId_userId: identity,
      },
    });
  }

  async setPreference(
    identity: AgentIdentity,
    availability: Availability,
    reason?: string,
  ) {
    return prisma.$transaction(async (tx) => {
      const existing = await tx.agentPresence.findUnique({
        where: {
          organizationId_userId: identity,
        },
      });

      if (existing?.availability === availability) {
        return existing;
      }

      const updated = await tx.agentPresence.upsert({
        where: {
          organizationId_userId: identity,
        },
        create: {
          ...identity,
          availability,
          updatedById: identity.userId,
        },
        update: {
          availability,
          updatedById: identity.userId,
        },
      });

      await tx.agentPresenceEvent.create({
        data: {
          ...identity,
          actorId: identity.userId,
          fromStatus: existing?.availability ?? null,
          toStatus: availability,
          reason: reason ?? null,
        },
      });

      return updated;
    });
  }
}
