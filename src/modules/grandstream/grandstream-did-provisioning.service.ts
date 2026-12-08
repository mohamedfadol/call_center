import { GrandstreamClient } from "./grandstream.client";

type Trunk = { trunk_index: string | number; trunk_name: string };
type Route = {
  inbound_rt_index: string | number;
  inbound_rt_name?: string;
  trunk_index: string | number;
  did_pattern_match_list?: string;
  did_pattern_match?: string;
  destination_type?: string;
  ringgroup?: string;
  out_of_service?: string;
};
type RouteDetail = {
  inbound_routes?: Route;
  did_pattern_match?: Array<{ did_pattern_match: string }>;
};
type InboundSnapshot = { inbound_route?: Route[]; total_page?: number };
type AddResponse = { need_apply?: string; inbound_rt_index?: string | number };

export type CreateDidInput = {
  did: string;
  ringGroup: string;
  trunkName: string;
  name?: string;
};

export function patternsForDid(did: string): string[] {
  if (!/^\+96611\d{7}$/.test(did))
    throw new Error("Expected Saudi Riyadh DID: +96611XXXXXXX");
  const international = did.slice(1);
  const local = did.slice(4);
  return [
    `_00${international}`,
    `_0${local}`,
    `_${local}`,
    `_${international}`,
  ].sort();
}

function routePatterns(route: Route): string[] {
  return [
    ...new Set(
      String(route.did_pattern_match_list ?? route.did_pattern_match ?? "")
        .split(/[\n,]+/)
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ].sort();
}
function isEnabled(route: Route): boolean {
  return String(route.out_of_service ?? "no").toLowerCase() !== "yes";
}
function hasWildcard(pattern: string): boolean {
  return pattern.startsWith("_") && /[XZN.!\[\]]/i.test(pattern.slice(1));
}
function equals(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((x, i) => x === right[i]);
}

export class GrandstreamDidProvisioningService {
  constructor(private readonly client: GrandstreamClient) {}

  private async snapshot(input: CreateDidInput) {
    const trunks = (
      await this.client.authenticatedRequest<{ voip_trunk?: Trunk[] }>(
        "listVoIPTrunk",
      )
    ).response?.voip_trunk;
    if (!Array.isArray(trunks)) throw new Error("Trunk snapshot is invalid");
    const trunk = trunks.find((t) => t.trunk_name === input.trunkName);
    if (!trunk) throw new Error(`Trunk not found: ${input.trunkName}`);
    const trunkIndex = Number(trunk.trunk_index);
    if (!Number.isSafeInteger(trunkIndex) || trunkIndex < 1)
      throw new Error("Invalid trunk index");
    const snapshot = (
      await this.client.authenticatedRequest<InboundSnapshot>(
        "listInboundRoute",
      )
    ).response;
    if (
      !Array.isArray(snapshot?.inbound_route) ||
      Number(snapshot.total_page ?? 1) !== 1
    ) {
      throw new Error("Inbound route snapshot incomplete. Refusing changes.");
    }
    return {
      trunkIndex,
      routes: snapshot.inbound_route.filter(
        (r) => Number(r.trunk_index) === trunkIndex,
      ),
    };
  }

  async inspect(input: CreateDidInput) {
    const patterns = patternsForDid(input.did);
    if (!/^\d{2,8}$/.test(input.ringGroup))
      throw new Error("Invalid ring group extension");
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(input.trunkName))
      throw new Error("Invalid trunk name");
    const name = input.name ?? `Bevatel-DID-${input.did.slice(-3)}`;
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(name))
      throw new Error("Invalid route name");
    const { trunkIndex, routes } = await this.snapshot(input);
    const direct = routes.filter(
      (r) => isEnabled(r) && routePatterns(r).some((p) => patterns.includes(p)),
    );
    const wildcards = routes.filter(
      (r) => isEnabled(r) && routePatterns(r).some(hasWildcard),
    );
    const exact = direct.filter(
      (r) =>
        r.destination_type === "ringgroup" &&
        String(r.ringgroup) === input.ringGroup &&
        equals(routePatterns(r), patterns),
    );
    const assessment =
      direct.length === 1 && exact.length === 1 && wildcards.length === 0
        ? "EXACT_ROUTE_EXISTS"
        : direct.length || wildcards.length
          ? "CONFLICT_REVIEW_REQUIRED"
          : "READY_FOR_CREATION";
    return {
      assessment,
      did: input.did,
      ringGroup: input.ringGroup,
      trunkName: input.trunkName,
      trunkIndex,
      name,
      patterns,
      activeDirect: direct.map((r) => ({
        index: r.inbound_rt_index,
        name: r.inbound_rt_name,
        ringGroup: r.ringgroup,
        patterns: routePatterns(r),
      })),
      activeWildcards: wildcards.map((r) => ({
        index: r.inbound_rt_index,
        patterns: routePatterns(r),
      })),
    };
  }

  async create(input: CreateDidInput) {
    const before = await this.inspect(input);
    if (before.assessment === "EXACT_ROUTE_EXISTS")
      return { result: "ALREADY_EXISTS", before, writeSent: false };
    if (before.assessment !== "READY_FOR_CREATION")
      throw new Error(`Creation blocked: ${before.assessment}`);

    const fields: Record<string, unknown> = {
      trunk_index: String(before.trunkIndex),
      inbound_rt_name: before.name,
      out_of_service: "no",
      cid_pattern_mode: "None",
      dial_trunk: "no",
      permission: "internal",
      special_tone: "",
      alertinfo: "",
      ringtone: "Ring-External.wav",
      auto_recording: "no",
      enable_fax_detect: "no",
      fax_intelligent_route: "email",
      fax_intelligent_route_destination: "100",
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
        before.patterns.map((did_pattern_match) => ({ did_pattern_match })),
      ),
      multi_mode: "[]",
      time_condition: "[]",
      seamless_transfer_did_whitelist: "",
    };

    const response = await this.client.authenticatedRequest<AddResponse>(
      "addInboundRoute",
      fields,
    );
    const after = await this.inspect(input);
    if (after.assessment !== "EXACT_ROUTE_EXISTS") {
      throw new Error(
        `WRITE_RESULT_UNCERTAIN: addInboundRoute returned status 0 but verification=${after.assessment}. Check PBX manually before retrying.`,
      );
    }
    const match = after.activeDirect[0];
    const detail = (
      await this.client.authenticatedRequest<RouteDetail>("getInboundRoute", {
        inbound_route: String(match.index),
      })
    ).response;
    if (
      !detail?.inbound_routes ||
      String(detail.inbound_routes.ringgroup) !== input.ringGroup ||
      !equals(
        [
          ...new Set(
            (detail.did_pattern_match ?? []).map((x) => x.did_pattern_match),
          ),
        ].sort(),
        before.patterns,
      )
    ) {
      throw new Error(
        "WRITE_RESULT_UNCERTAIN: detailed read-back mismatch; inspect manually",
      );
    }
    return {
      result: "CREATED_PENDING_APPLY",
      before,
      after,
      routeIndex: match.index,
      needApply: response.response?.need_apply ?? "unknown",
      writeSent: true,
      note: "Apply Changes must be completed via Grandstream GUI. Do not mark synced or assume calls are live.",
    };
  }
}
