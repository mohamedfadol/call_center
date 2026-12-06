
export type Availability = 'AVAILABLE' | 'BUSY' | 'AWAY';
export type EffectivePresence = | Availability | 'OFFLINE' | 'ON_CALL';

export interface AgentIdentity {
  organizationId: string;
  userId: string;
}

export interface AgentPresenceSnapshot extends AgentIdentity {
  availability: Availability;
  effectiveStatus: EffectivePresence;
  connected: boolean;
  onCall: boolean;
  updatedAt: Date | null;
}

export function isAvailability(value: unknown): value is Availability {
  return value === 'AVAILABLE' || value === 'BUSY' || value === 'AWAY';
}
