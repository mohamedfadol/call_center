import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { z } from "zod";
import { GrandstreamClient } from "./grandstream.client";
import type { AuthenticatedRequest } from "../../middleware/auth.middleware";

const inboundSchema = z.object({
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
const outboundSchema = z.object({
  name: z
    .string()
    .min(3)
    .max(24)
    .regex(/^[A-Za-z0-9_-]+$/),
  trunkName: z.string().min(1).default("STC_SIP"),
  patterns: z
    .array(z.string().regex(/^_[0-9XZNxzn.!\[\]-]{2,32}$/))
    .min(1)
    .max(10),
  permission: z
    .enum(["internal", "local", "national", "international"])
    .default("national"),
  autoRecording: z.boolean().default(true),
  disabled: z.boolean().default(true),
});
type Inbound = z.infer<typeof inboundSchema>;
type Outbound = z.infer<typeof outboundSchema>;
type Trunk = {
  trunk_index: string | number;
  trunk_name: string;
};

type InboundRoute = {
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

type OutboundRoute = {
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

function patternsForDid(did: string): string[] {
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

function patternTokens(value: string | undefined): string[] {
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

function conflict(message: string): never {
  throw new RoutingError(409, message);
}

class RoutingError extends Error {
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

async function trunkIndex(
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

async function readInbound(client: GrandstreamClient) {
  return assertSnapshot<InboundRoute>(
    await client.authenticatedRequest<Page<InboundRoute>>("listInboundRoute", {
      item_num: "1000",
      page: "1",
    }),
    "inbound_route",
  );
}

async function readOutbound(client: GrandstreamClient) {
  return assertSnapshot<OutboundRoute>(
    await client.authenticatedRequest<Page<OutboundRoute>>(
      "listOutboundRoute",
      { item_num: "1000", page: "1" },
    ),
    "outbound_route",
  );
}

async function inspectInbound(client: GrandstreamClient, input: Inbound) {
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
    );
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
    );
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

async function inspectOutbound(client: GrandstreamClient, input: Outbound) {
  const index = await trunkIndex(client, input.trunkName);
  const routes = await readOutbound(client);

  for (const route of routes) {
    if (route.outbound_rt_name === input.name)
      conflict(`Outbound route name already exists: ${input.name}`);
    if (Number(route.default_trunk_index) !== index) continue;
    const existing = patternTokens(route.pattern);
    if (existing.some((p) => input.patterns.includes(p)))
      conflict(
        `Outbound pattern already exists on same trunk: ${route.outbound_rt_name ?? "unnamed"}`,
      );
  }

  return {
    trunkIndex: index,
    patterns: input.patterns,
    warning:
      "Outbound patterns may overlap other trunks or earlier routes; review sequence and extension privileges.",
  };
}

function inboundPayload(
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
function outboundPayload(
  input: Outbound,
  trunk: number,
): Record<string, unknown> {
  return {
    outbound_rt_name: input.name,
    out_of_service: input.disabled ? "yes" : "no",
    permission: input.permission,
    pin_sets_id: "",
    pinset_with_permission: "no",
    password: "",
    auto_recording: input.autoRecording ? "yes" : "no",
    country_prefix: "",
    enable_wlist: "no",
    fullcallid: "",
    custom_member: "",
    members: "",
    default_trunk_index: String(trunk),
    strip: "0",
    prepend: "",
    time_mode: "0",
    failover_outbound_data: "[]",
    time_condition: "[]",
    trunk_time_condition: "[]",
    pattern: JSON.stringify(input.patterns.map((match) => ({ match }))),
    limitime: "",
  };
}

function requireAccess(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  const allowed = (process.env.GRANDSTREAM_ROUTING_ALLOWED_ROLES ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!req.user?.organizationId)
    return res.status(401).json({ success: false, message: "Unauthorized" });
  if (!allowed.includes(req.user.role))
    return res
      .status(403)
      .json({ success: false, message: "Routing access denied" });
  next();
}

async function withClient<T>(
  fn: (client: GrandstreamClient) => Promise<T>,
): Promise<T> {
  const client = new GrandstreamClient();
  try {
    return await fn(client);
  } finally {
    await client.logout().catch(() => undefined);
  }
}

function errorResponse(res: Response, error: unknown) {
  const status = error instanceof RoutingError ? error.httpStatus : 502;
  console.error(
    "[Grandstream routing]",
    error instanceof Error ? error.message : String(error),
  );
  return res.status(status).json({
    success: false,
    message:
      error instanceof RoutingError
        ? error.message
        : "Grandstream routing request failed",
  });
}

const updateSchema = z
  .object({
    expectedName: z.string(),
    autoRecording: z.boolean(),
  })
  .strict();

type Direction = "inbound" | "outbound";

const testInbound: Inbound = {
  name: "Bevatel-Inbound-API-Test",
  trunkName: "STC_SIP",
  did: "+966110000001",
  ringGroup: "4000",
  autoRecording: true,
  disabled: true,
};

const testOutbound: Outbound = {
  name: "Bevatel-Out-Test-02",
  trunkName: "STC_SIP",
  patterns: ["_900000000001", "_900000000002"],
  permission: "national",
  autoRecording: true,
  disabled: true,
};

function samePatterns(a: string[], b: string[]) {
  return (
    a.length === b.length && [...a].sort().join(",") === [...b].sort().join(",")
  );
}

async function getRoute(
  client: GrandstreamClient,
  direction: Direction,
  id: string,
) {
  if (!/^[1-9]\d*$/.test(id))
    throw new RoutingError(422, "Invalid route index");
  const rows =
    direction === "inbound"
      ? await readInbound(client)
      : await readOutbound(client);
  const matches = rows.filter(
    (r) =>
      String(
        direction === "inbound"
          ? (r as InboundRoute).inbound_rt_index
          : (r as OutboundRoute).outbound_rt_index,
      ) === id,
  );
  if (!matches.length) throw new RoutingError(404, "Route not found");
  if (matches.length !== 1) conflict("Ambiguous route index");
  return matches[0] as unknown as Record<string, unknown>;
}

async function prepareTestUpdate(
  client: GrandstreamClient,
  direction: Direction,
  id: string,
  input: z.infer<typeof updateSchema>,
) {
  const inbound = direction === "inbound";
  const fixture = inbound ? testInbound : testOutbound;
  const index = await trunkIndex(client, fixture.trunkName);
  const current = await getRoute(client, direction, id);
  const name = current[inbound ? "inbound_rt_name" : "outbound_rt_name"];
  const patterns = inbound
    ? patternsForDid(testInbound.did)
    : testOutbound.patterns;
  const actual = patternTokens(
    String(current[inbound ? "did_pattern_match_list" : "pattern"] || ""),
  );
  if (
    id !== (inbound ? "26" : "1") ||
    name !== fixture.name ||
    input.expectedName !== name ||
    index !== 2 ||
    Number(current[inbound ? "trunk_index" : "default_trunk_index"]) !==
      index ||
    current.out_of_service !== "yes" ||
    !samePatterns(actual, patterns)
  )
    conflict("Only the verified disabled test route may be updated");
  if (!["yes", "no"].includes(String(current.auto_recording)))
    conflict("Unknown recording status");
  const payload = inbound
    ? inboundPayload(
        { ...testInbound, autoRecording: input.autoRecording },
        index,
        patterns,
      )
    : outboundPayload(
        { ...testOutbound, autoRecording: input.autoRecording },
        index,
      );

  for (const [key, value] of Object.entries(payload)) {
    if (
      ["auto_recording", "pattern", "did_pattern_match", "members"].includes(
        key,
      )
    )
      continue;
    if (key in current && String(current[key]) !== String(value))
      conflict(`Test route configuration drift: ${key}`);
  }

  if (inbound) {
    const members = current.members;
    if (
      !Array.isArray(members) ||
      members.length !== 1 ||
      members[0].tc !== "0" ||
      members[0].destination_type !== "ringgroup" ||
      String(members[0].ringgroup) !== "4000" ||
      String(members[0].did_strip) !== "0"
    )
      conflict("Unexpected inbound destination configuration");
    delete payload.trunk_index;
    payload.inbound_route = id;
  } else {
    if (
      !Array.isArray(current.members) ||
      current.members.length !== 0 ||
      ["a", "b", "c"].some((k) => current[`failover_${k}_trunk_index`] !== "")
    )
      conflict("Unexpected outbound member or failover configuration");
    payload.outbound_route = id;
  }
  return {
    current,
    payload,
    action: inbound ? "updateInboundRoute" : "updateOutboundRoute",
    changed: current.auto_recording !== payload.auto_recording,
  };
}

export function createGrandstreamRoutingRoutes(): Router {
  const router = Router();
  router.use(requireAccess);

  const applySchema = z
    .object({ confirmation: z.literal("APPLY_ALL_PBX_CHANGES") })
    .strict();
  let applyInProgress = false;
  const applyAccess = (req: Request, res: Response, next: NextFunction) => {
    if ((req as AuthenticatedRequest).user?.role !== "SUPER_ADMIN")
      return res
        .status(403)
        .json({ success: false, message: "Platform administrator required" });
    next();
  };

  const applyInfo = () => ({
    enabled: process.env.GRANDSTREAM_ROUTING_APPLY_ENABLED === "true",
    routeWritesDisabled:
      process.env.GRANDSTREAM_ROUTING_WRITE_ENABLED === "false",
    pendingChanges: "UNKNOWN",
    scope: "ALL_PBX_CHANGES",
    apiSupport: "UNVERIFIED",
    inProgress: applyInProgress,
  });

  router.get("/apply/status", applyAccess, (_req, res) =>
    res.json({ success: true, data: applyInfo() }),
  );
  router.post("/apply/preview", applyAccess, (_req, res) =>
    res.json({
      success: true,
      data: {
        ...applyInfo(),
        action: "applyChanges",
        payload: { settings: "" },
        status: "REQUIRES_OPERATOR_REVIEW",
        warning:
          "All pending PBX changes may be applied; review the PBX console and active calls first.",
      },
    }),
  );

  router.post("/apply", applyAccess, async (req, res) => {
    if (
      process.env.GRANDSTREAM_ROUTING_APPLY_ENABLED !== "true" ||
      process.env.GRANDSTREAM_ROUTING_WRITE_ENABLED !== "false"
    )
      return res.status(403).json({
        success: false,
        message: "Apply must be enabled and route writes explicitly disabled",
      });
    if (!applySchema.safeParse(req.body).success)
      return res.status(422).json({
        success: false,
        message: "Explicit global apply confirmation required",
      });
    if (applyInProgress)
      return res
        .status(409)
        .json({ success: false, message: "Apply already in progress" });
    applyInProgress = true;
    try {
      const sent = await withClient((c) =>
        c.authenticatedRequest<{ settings?: string | number }>("applyChanges", {
          settings: "",
        }),
      );
      return res.status(202).json({
        success: true,
        data: {
          accepted: sent.status === 0,
          settings: sent.response?.settings ?? null,
          verification: "PENDING_MANUAL_CHECK",
          scope: "ALL_PBX_CHANGES",
          applyChanges: "RESPONSE_RECEIVED",
        },
      });
    } catch (e) {
      console.error(
        "[Grandstream apply]",
        e instanceof Error ? e.message : String(e),
      );
      return res.status(502).json({
        success: false,
        message:
          "Apply outcome unconfirmed. Check PBX console before any retry.",
        data: {
          verification: "UNKNOWN",
          applyChanges: "MANUAL_CHECK_REQUIRED",
        },
      });
    } finally {
      applyInProgress = false;
    }
  });

  router.get("/inbound", async (_req, res) => {
    try {
      return res.json({ success: true, data: await withClient(readInbound) });
    } catch (e) {
      return errorResponse(res, e);
    }
  });

  router.get("/outbound", async (_req, res) => {
    try {
      return res.json({ success: true, data: await withClient(readOutbound) });
    } catch (e) {
      return errorResponse(res, e);
    }
  });

  router.post("/inbound/preview", async (req, res) => {
    const p = inboundSchema.safeParse(req.body);
    if (!p.success)
      return res
        .status(422)
        .json({ success: false, errors: p.error.flatten() });
    try {
      return res.json({
        success: true,
        data: await withClient(async (c) => {
          const check = await inspectInbound(c, p.data);
          return {
            ...check,
            payload: check.canCreate
              ? inboundPayload(p.data, check.trunkIndex, check.patterns)
              : null,
          };
        }),
      });
    } catch (e) {
      return errorResponse(res, e);
    }
  });

  router.post("/outbound/preview", async (req, res) => {
    const p = outboundSchema.safeParse(req.body);
    if (!p.success)
      return res.status(422).json({
        success: false,
        errors: p.error.flatten(),
      });
    try {
      return res.json({
        success: true,
        data: await withClient(async (c) => {
          const check = await inspectOutbound(c, p.data);
          return {
            ...check,
            payload: outboundPayload(p.data, check.trunkIndex),
          };
        }),
      });
    } catch (e) {
      return errorResponse(res, e);
    }
  });

  for (const direction of ["inbound", "outbound"] as const) {
    router.post(`/${direction}`, async (req: Request, res: Response) => {
      if (process.env.GRANDSTREAM_ROUTING_WRITE_ENABLED !== "true")
        return res.status(403).json({
          success: false,
          message:
            "PBX route writes disabled. Set  WRITE ENABLED only after controlled testing.",
        });
      const parsed = (
        direction === "inbound" ? inboundSchema : outboundSchema
      ).safeParse(req.body);
      if (!parsed.success)
        return res
          .status(422)
          .json({ success: false, errors: parsed.error.flatten() });
      try {
        const result = await withClient(async (client) => {
          if (direction === "inbound") {
            const input = inboundSchema.parse(req.body);
            if (!input.disabled)
              throw new RoutingError(
                409,
                "Controlled testing permits disabled inbound routes only",
              );
            const check = await inspectInbound(client, input);
            if (!check.canCreate)
              return {
                ...check,
                accepted: false,
                applyChanges: "NOT_REQUESTED",
              };
            const sent = await client.authenticatedRequest<{
              need_apply?: string;
            }>(
              "addInboundRoute",
              inboundPayload(input, check.trunkIndex, check.patterns),
            );
            return {
              accepted: sent.status === 0,
              needApply: sent.response?.need_apply ?? null,
              routeName: input.name,
              verification: "PENDING",
              applyChanges: "MANUAL_REQUIRED",
            };
          }
          const input = outboundSchema.parse(req.body);
          if (!input.disabled)
            conflict(
              "Controlled testing permits disabled outbound routes only",
            );
          const check = await inspectOutbound(client, input);
          const sent = await client.authenticatedRequest<{
            need_apply?: string;
          }>("addOutboundRoute", outboundPayload(input, check.trunkIndex));
          return {
            accepted: sent.status === 0,
            needApply: sent.response?.need_apply ?? null,
            routeName: input.name,
            verification: "PENDING",
            applyChanges: "MANUAL_REQUIRED",
          };
        });
        if ("canCreate" in result && result.canCreate === false)
          return res.status(200).json({
            success: true,
            data: result,
            message: "Existing route found; no PBX write performed.",
          });
        return res.status(202).json({
          success: true,
          data: result,
          message:
            "PBX write response received; verify route and apply changes manually.",
        });
      } catch (e) {
        return errorResponse(res, e);
      }
    });
  }

  for (const direction of ["inbound", "outbound"] as const) {
    router.get(`/${direction}/:id`, async (req, res) => {
      try {
        return res.json({
          success: true,
          data: await withClient((c) =>
            getRoute(c, direction, String(req.params.id)),
          ),
        });
      } catch (e) {
        return errorResponse(res, e);
      }
    });

    for (const preview of [true, false]) {
      const handler = async (req: Request, res: Response) => {
        if (
          !preview &&
          process.env.GRANDSTREAM_ROUTING_WRITE_ENABLED !== "true"
        )
          return res
            .status(403)
            .json({ success: false, message: "PBX route writes disabled" });
        const parsed = updateSchema.safeParse(req.body);
        if (!parsed.success)
          return res
            .status(422)
            .json({ success: false, errors: parsed.error.flatten() });
        try {
          const result = await withClient(async (c) => {
            const plan = await prepareTestUpdate(
              c,
              direction,
              String(req.params.id),
              parsed.data,
            );
            if (preview) return { ...plan, status: "READY_FOR_REVIEW" };
            if (!plan.changed)
              return {
                accepted: false,
                verification: "ALREADY_MATCHES",
                applyChanges: "NOT_REQUESTED",
              };
            const sent = await c.authenticatedRequest<{ need_apply?: string }>(
              plan.action,
              plan.payload,
            );
            let verification = "PENDING";
            try {
              const after = await prepareTestUpdate(
                c,
                direction,
                String(req.params.id),
                parsed.data,
              );
              verification = after.changed ? "MISMATCH" : "VERIFIED";
            } catch {
              verification = "PENDING";
            }
            return {
              accepted: sent.status === 0,
              needApply: sent.response?.need_apply ?? null,
              verification,
              applyChanges: "MANUAL_REQUIRED",
            };
          });
          return res
            .status(
              preview || ("accepted" in result && !result.accepted) ? 200 : 202,
            )
            .json({ success: true, data: result });
        } catch (e) {
          return errorResponse(res, e);
        }
      };
      if (preview) router.post(`/${direction}/:id/preview`, handler);
      else router.patch(`/${direction}/:id`, handler);
    }
  }

  const deleteSchema = z.object({ expectedName: z.string().min(1) }).strict();
  for (const direction of ["inbound", "outbound"] as const) {
    for (const preview of [true, false]) {
      const handler = async (req: Request, res: Response) => {
        if (
          !preview &&
          process.env.GRANDSTREAM_ROUTING_WRITE_ENABLED !== "true"
        )
          return res
            .status(403)
            .json({ success: false, message: "PBX route writes disabled" });
        const parsed = deleteSchema.safeParse(req.body);
        if (!parsed.success)
          return res
            .status(422)
            .json({ success: false, errors: parsed.error.flatten() });
        try {
          const result = await withClient(async (c) => {
            const id = String(req.params.id);
            const inbound = direction === "inbound";
            const fixture = inbound ? testInbound : testOutbound;
            if (
              !/^[1-9]\d*$/.test(id) ||
              parsed.data.expectedName !== fixture.name
            )
              conflict("Only the named test fixture may be deleted");
            const index = await trunkIndex(c, fixture.trunkName);
            const current = await getRoute(c, direction, id);
            const nameKey = inbound ? "inbound_rt_name" : "outbound_rt_name";
            const trunkKey = inbound ? "trunk_index" : "default_trunk_index";
            const patterns = inbound
              ? patternsForDid(testInbound.did)
              : testOutbound.patterns;
            const actual = patternTokens(
              String(
                current[inbound ? "did_pattern_match_list" : "pattern"] || "",
              ),
            );
            if (
              index !== 2 ||
              current[nameKey] !== fixture.name ||
              Number(current[trunkKey]) !== index ||
              current.out_of_service !== "yes" ||
              !samePatterns(actual, patterns)
            )
              conflict("Test route identity or disabled status mismatch");
            if (
              inbound &&
              (current.destination_type !== "ringgroup" ||
                String(current.ringgroup) !== "4000")
            )
              conflict("Unexpected inbound destination");
            const action = inbound
              ? "deleteInboundRoute"
              : "deleteOutboundRoute";
            const payload = inbound
              ? { inbound_route: id }
              : { outbound_route: id };
            if (preview)
              return { current, action, payload, status: "READY_FOR_REVIEW" };
            const sent = await c.authenticatedRequest<{ need_apply?: string }>(
              action,
              payload,
            );
            let verification = "PENDING";
            try {
              const rows =
                direction === "inbound"
                  ? await readInbound(c)
                  : await readOutbound(c);
              const remaining = rows.some((r) => {
                const row = r as unknown as Record<string, unknown>;
                return (
                  row[nameKey] === fixture.name ||
                  (Number(row[trunkKey]) === index &&
                    samePatterns(
                      patternTokens(
                        String(
                          row[inbound ? "did_pattern_match_list" : "pattern"] ||
                            "",
                        ),
                      ),
                      patterns,
                    ))
                );
              });
              verification = remaining ? "MISMATCH" : "VERIFIED";
            } catch {}
            return {
              accepted: sent.status === 0,
              needApply: sent.response?.need_apply ?? null,
              verification,
              applyChanges: "MANUAL_REQUIRED",
            };
          });
          return res
            .status(preview ? 200 : 202)
            .json({ success: true, data: result });
        } catch (e) {
          return errorResponse(res, e);
        }
      };
      if (preview) router.post(`/${direction}/:id/delete/preview`, handler);
      else router.delete(`/${direction}/:id`, handler);
    }
  }
  return router;
}

export const createGrandstreamRoutingRouter = createGrandstreamRoutingRoutes;
