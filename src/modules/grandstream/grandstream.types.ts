export type CallStatus = | 'INITIATED' | 'RINGING' | 'ANSWERED' | 'ENDED' | 'FAILED';
export interface GrandstreamCall {
  id: string;
  caller: string;
  callee: string;
  status: CallStatus;
  startedAt: string;
  answeredAt: string | null;
  endedAt: string | null;
}

 