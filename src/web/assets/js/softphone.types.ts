
export interface SipCredentials {
  websocketUrl: string;
  sipUri: string;
  authorizationUsername: string;
  authorizationPassword: string;
  displayName?: string;
}

export type SoftphoneStatus =
  | "DISCONNECTED"
  | "CONNECTING"
  | "REGISTERING"
  | "REGISTERED"
  | "INCOMING"
  | "OUTGOING"
  | "IN_CALL"
  | "ERROR";

export interface SoftphoneState {
  status: SoftphoneStatus;
  remoteNumber: string;
  remoteName: string | null;
  ringGroupName?: string | null;
  muted: boolean;
  held: boolean;
  error: string | null;
}
 