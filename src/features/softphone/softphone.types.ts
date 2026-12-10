export type SoftphoneStatus =
  | "DISCONNECTED"
  | "CONNECTING"
  | "REGISTERING"
  | "REGISTERED"
  | "OUTGOING"
  | "INCOMING"
  | "IN_CALL"
  | "ERROR";

export interface SipCredentials {
  websocketUrl: string;
  sipUri: string;
  authorizationUsername: string;
  authorizationPassword: string;
  displayName?: string;
}

export interface SoftphoneState {
  status: SoftphoneStatus;
  remoteNumber: string;
  muted: boolean;
  error: string | null;
}
