import { randomUUID } from "node:crypto";
import { presenceRedis } from "../agent-presence.runtime";
import { AgentPresenceRepository } from "../repositories/agent-presence.repository";
import {
  isAvailability,
  type AgentIdentity,
  type Availability,
  type AgentPresenceSnapshot,
} from "../agent-presence.types";

const LEASE_SECONDS = 90;
export class AgentPresenceService {
  constructor(private readonly repository = new AgentPresenceRepository()) {}

  private prefix(identity: AgentIdentity): string {
    return `bevatel:presence:v1:${identity.organizationId}:${identity.userId}`;
  }

  private leaseKey(identity: AgentIdentity, socketId: string): string {
    return `${this.prefix(identity)}:${socketId}`;
  }

  private callKey(identity: AgentIdentity): string {
    return `bevatel:presence:v1:call:${identity.organizationId}:${identity.userId}`;
  }

  async connect(identity: AgentIdentity, socketId: string): Promise<void> {
    await presenceRedis.set(
      this.leaseKey(identity, socketId),
      randomUUID(),
      "EX",
      LEASE_SECONDS,
    );
  }

  async heartbeat(identity: AgentIdentity, socketId: string): Promise<void> {
    await presenceRedis.expire(
      this.leaseKey(identity, socketId),
      LEASE_SECONDS,
    );
  }

  async disconnect(identity: AgentIdentity, socketId: string): Promise<void> {
    await presenceRedis.del(this.leaseKey(identity, socketId));
  }

  private async isConnected(identity: AgentIdentity): Promise<boolean> {
    let cursor = "0";
    const pattern = `${this.prefix(identity)}:*`;
    do {
      const [nextCursor, keys] = await presenceRedis.scan(
        cursor,
        "MATCH",
        pattern,
        "COUNT",
        100,
      );

      cursor = nextCursor;
      if (keys.length > 0) {
        const results = await presenceRedis
          .pipeline(keys.map((key) => ["exists", key]))
          .exec();
        if (results?.some(([error, value]) => !error && value === 1)) {
          return true;
        }
      }
    } while (cursor !== "0");

    return false;
  }

  async setAvailability(
    identity: AgentIdentity,
    value: unknown,
    reason?: string,
  ): Promise<AgentPresenceSnapshot> {
    if (!isAvailability(value)) {
      throw new Error("INVALID_AVAILABILITY");
    }

    if (reason && reason.length > 500) {
      throw new Error("INVALID_REASON");
    }

    await this.repository.setPreference(identity, value, reason);
    return this.getSnapshot(identity);
  }

  async getSnapshot(identity: AgentIdentity): Promise<AgentPresenceSnapshot> {
    const [preference, connected, onCallValue] = await Promise.all([
      this.repository.getPreference(identity),
      this.isConnected(identity),
      presenceRedis.exists(this.callKey(identity)),
    ]);

    const availability: Availability = preference?.availability ?? "AVAILABLE";
    const onCall = onCallValue === 1;
    const effectiveStatus = !connected
      ? "OFFLINE"
      : onCall
        ? "ON_CALL"
        : availability;
    return {
      ...identity,
      availability,
      effectiveStatus,
      connected,
      onCall,
      updatedAt: preference?.updatedAt ?? null,
    };
  }

  async isEligibleForAssignment(identity: AgentIdentity): Promise<boolean> {
    const snapshot = await this.getSnapshot(identity);

    return snapshot.effectiveStatus === "AVAILABLE";
  }
}
