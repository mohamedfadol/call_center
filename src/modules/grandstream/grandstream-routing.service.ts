import { z } from "zod";
import { GrandstreamClient } from "./grandstream.client";
export const inboundSchema = z.object({
  name: z
    .string()
    .min(3)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/),
  trunkName: z.string().min(1).default("STC_SIP"),
  did: z.string().regex(/^\+96611\d{7}$/),
  ringGroup: z.string().regex(/^\d{2,10}$/),
  autoRecording: z.boolean().default(true),
  disabled: z.boolean().default(true),
});
export type Inbound = z.infer<typeof inboundSchema>;
type Trunk = { trunk_index: string | number; trunk_name: string };
export type InboundRoute = {
  inbound_rt_index?: number | string;
  destination_type?: string;
  auto_recording?: string;
  cid_pattern_mode?: string;
  enable_inbound_muti_mode?: string;
  en_multi_mode?: string;
  members?: Array<Record<string, unknown>>;
  inbound_rt_name?: string;
  trunk_index?: string | number;
  did_pattern_match?: string;
  did_pattern_match_list?: string;
  ringgroup?: string;
  out_of_service?: string;
};

export type OutboundRoute = {
  outbound_rt_index?: number | string;
  outbound_rt_name?: string;
  default_trunk_index?: string | number;
  pattern?: string;
  out_of_service?: string;
};

type Page<T> = {
  total_page?: number;
  total_item?: number;
  inbound_route?: T[];
  outbound_route?: T[];
};

export function patternsForDid(did: string): string[] {
  const international = did.slice(1);
  const national = `0${did.slice(4)}`;
  const local = did.slice(4);
  return [
    `_00${international}`,
    `_${national}`,
    `_${local}`,
    `_${international}`,
  ];
}

export function patternTokens(value: string | undefined): string[] {
  if (!value) return [];
  try {
    const json: unknown = JSON.parse(value);
    if (Array.isArray(json))
      return json
        .map((v) =>
          typeof v === "object" && v !== null
            ? String(
                (v as Record<string, unknown>).did_pattern_match ??
                  (v as Record<string, unknown>).match ??
                  "",
              )
            : String(v),
        )
        .filter(Boolean);
  } catch {}
  return value
    .split(/[,\n]+/)
    .map((v) => v.trim())
    .filter(Boolean);
}

export function conflict(message: string): never {
  throw new RoutingError(409, message);
}

export class RoutingError extends Error {
  constructor(
    public readonly httpStatus: number,
    message: string,
  ) {
    super(message);
  }
}

function assertSnapshot<T>(
  response: { response?: Page<T> },
  field: "inbound_route" | "outbound_route",
): T[] {
  const body = response.response;
  const list = body?.[field];
  if (
    !Array.isArray(list) ||
    Number(body?.total_page ?? 1) !== 1 ||
    (body?.total_item !== undefined && Number(body.total_item) > list.length)
  ) {
    throw new RoutingError(
      503,
      "Incomplete PBX route snapshot; no write performed",
    );
  }
  return list;
}

export async function trunkIndex(
  client: GrandstreamClient,
  name: string,
): Promise<number> {
  const r = await client.authenticatedRequest<{ voip_trunk?: Trunk[] }>(
    "listVoIPTrunk",
  );
  const trunks = r.response?.voip_trunk;
  if (!Array.isArray(trunks))
    throw new RoutingError(503, "Cannot read SIP trunks");
  const trunk = trunks.find((t) => t.trunk_name === name);
  if (!trunk) throw new RoutingError(422, `Trunk not found: ${name}`);
  const index = Number(trunk.trunk_index);
  if (!Number.isInteger(index) || index <= 0)
    throw new RoutingError(503, "Invalid PBX trunk index");
  return index;
}

export async function readInbound(client: GrandstreamClient) {
  return assertSnapshot<InboundRoute>(
    await client.authenticatedRequest<Page<InboundRoute>>("listInboundRoute", {
      item_num: "1000",
      page: "1",
    }),
    "inbound_route",
  );
}

export async function readOutbound(client: GrandstreamClient) {
  return assertSnapshot<OutboundRoute>(
    await client.authenticatedRequest<Page<OutboundRoute>>(
      "listOutboundRoute",
      { item_num: "1000", page: "1" },
    ),
    "outbound_route",
  );
}

export async function inspectInbound(
  client: GrandstreamClient,
  input: Inbound,
) {
  const index = await trunkIndex(client, input.trunkName);
  const patterns = patternsForDid(input.did);
  const routes = await readInbound(client);
  const matches: InboundRoute[] = [];
  const ignoredDisabled: Array<number | string | undefined> = [];

  for (const route of routes) {
    const label =
      route.inbound_rt_name?.trim() ||
      `#${route.inbound_rt_index ?? "unknown"}`;
    if (Number(route.trunk_index) !== index) {
      if (route.inbound_rt_name === input.name)
        conflict(`Inbound route name already exists: ${label}`);
      continue;
    }
    const existing = patternTokens(
      route.did_pattern_match_list || route.did_pattern_match,
    ).map((p) => (/^\d+$/.test(p) ? `_${p}` : p));
    const overlap = existing.some((p) => patterns.includes(p));
    if (route.out_of_service === "yes") {
      if (overlap || route.inbound_rt_name === input.name)
        conflict(`Disabled route reserves DID or name: ${label}`);
      ignoredDisabled.push(route.inbound_rt_index);
      continue;
    }
    if (route.out_of_service !== "no")
      conflict(`Unknown route status: ${label}`);
    if (overlap) matches.push(route);
    else if (route.inbound_rt_name === input.name)
      conflict(`Inbound route name already exists: ${label}`);
    if (!existing.length || existing.some((p) => !/^_?\d+$/.test(p)))
      conflict(
        `Active wildcard or unknown inbound pattern requires manual review: ${label}`,
      );
  }

  if (matches.length > 1)
    conflict(
      `Multiple active DID routes: ${matches.map((r) => r.inbound_rt_index).join(", ")}`,
    );
  if (matches.length === 1) {
    const r = matches[0];
    const existing = patternTokens(
      r.did_pattern_match_list || r.did_pattern_match,
    ).map((p) => (/^\d+$/.test(p) ? `_${p}` : p));
    const exact =
      new Set(existing).size === patterns.length &&
      patterns.every((p) => existing.includes(p));
    if (
      !exact ||
      r.destination_type !== "ringgroup" ||
      String(r.ringgroup) !== input.ringGroup ||
      r.cid_pattern_mode !== "None" ||
      r.enable_inbound_muti_mode !== "no" ||
      r.en_multi_mode !== "no" ||
      !Array.isArray(r.members) ||
      r.members.length !== 1 ||
      r.members[0].tc !== "0" ||
      r.members[0].destination_type !== "ringgroup" ||
      String(r.members[0].ringgroup) !== input.ringGroup
    )
      conflict(`Existing DID requires manual review: #${r.inbound_rt_index}`);
    return {
      trunkIndex: index,
      patterns,
      status: "EXACT_ROUTE_EXISTS",
      canCreate: false,
      existingRoute: r,
      ignoredDisabled,
    };
  }

  return {
    trunkIndex: index,
    patterns,
    status: "READY_FOR_REVIEW",
    canCreate: true,
    ignoredDisabled,
  };
}

export function inboundPayload(
  input: Inbound,
  trunk: number,
  patterns: string[],
): Record<string, unknown> {
  return {
    trunk_index: String(trunk),
    inbound_rt_name: input.name,
    out_of_service: input.disabled ? "yes" : "no",
    cid_pattern_mode: "None",
    dial_trunk: "no",
    permission: "internal",
    special_tone: "",
    alertinfo: "",
    ringtone: "Ring-External.wav",
    auto_recording: input.autoRecording ? "yes" : "no",
    enable_fax_detect: "no",
    fax_intelligent_route: "email",
    fax_intelligent_route_destination: "1000",
    auto_answer: "no",
    fax_tone_wait_time: "10",
    wait_prompt: "default",
    blocking_did_collect_calls: "no",
    prepend_trunk_name: "no",
    set_callerid_enable: "no",
    set_callerid_name: "${CALLERID(name)}",
    set_callerid_number: "${CALLERID(num)}",
    use_ldap_calleridname: "no",
    enable_inbound_muti_mode: "no",
    inbound_muti_mode: "0",
    inbound_suffix: "",
    en_multi_mode: "no",
    destination_type: "ringgroup",
    external_number: "",
    did_strip: "0",
    incoming_prepend: "",
    ext_fax: "no",
    ext_local: "yes",
    ext_group: "no",
    ext_queues: "no",
    ext_paging: "no",
    voicemenus: "no",
    ext_conference: "no",
    ext_multimedia_conference: "no",
    voicemailgroups: "no",
    ext_directory: "no",
    conference: "",
    paginggroup: "",
    fax: "",
    disa: "",
    directory: "",
    callback: "",
    voicemail: "",
    account: "",
    vmgroup: "",
    ivr: "",
    ringgroup: input.ringGroup,
    queue: "",
    announcement: "",
    multimedia_conference: "",
    did_pattern_allow: "",
    did_pattern_match: JSON.stringify(
      patterns.map((did_pattern_match) => ({ did_pattern_match })),
    ),
    multi_mode: "[]",
    time_condition: "[]",
    seamless_transfer_did_whitelist: "",
  };
}
