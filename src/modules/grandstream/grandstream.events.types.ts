export type CallStatus =
  | "REQUESTED"
  | "INITIATED"
  | "RINGING"
  | "ANSWERED"
  | "ENDED"
  | "FAILED";

export interface GrandstreamCall {
  id: string;
  caller: string;
  callee: string;
  status: CallStatus;
  startedAt: string;
  answeredAt: string | null;
  endedAt: string | null;
}

export interface GrandstreamCallEvent {
  uniqueid?: string;
  linkedid?: string;
  channel?: string;

  channel1?: string;
  channel2?: string;
  uniqueid1?: string;
  uniqueid2?: string;
  bridge_id?: string;
  bridge_time?: string;

  callername?: string | null;
  callernum?: string;
  connectedname?: string | null;
  connectednum?: string | null;

  callerid1?: string;
  callerid2?: string;
  name1?: string;
  name2?: string;

  state?: string;
  action?: "add" | "update" | "delete";
  chantype?: "bridge" | "unbridge";

  service?: string;
  alloc_time?: string;
  callid?: string | null;
  dial_service?: string;

  inbound_trunk_name?: string;
  outbound_trunk_name?: string;
}

export interface GrandstreamNotification {
  transactionid?: string;
  action: string;
  eventname?: string;
  eventbody?: GrandstreamCallEvent[];

  status?: number;
  challenge?: string;
  version?: number;
}

export interface GrandstreamWebSocketEnvelope {
  type: "request" | "response" | "event" | "notification";
  message: GrandstreamNotification | GrandstreamNotification[];
}
