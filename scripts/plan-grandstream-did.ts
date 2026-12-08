import "dotenv/config";
import { GrandstreamClient } from "../src/modules/grandstream/grandstream.client";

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
  did_pattern_match?: Array<{ did_pattern_match?: string }>;
};
const did = process.argv[2] ?? "+966114885180";
const ringGroup = process.argv[3] ?? "6000";
const trunkName = process.argv[4] ?? "STC_SIP";

function patternsFor(value: string): string[] {
  if (!/^\+96611\d{7}$/.test(value))
    throw new Error("Expected Riyadh DID in +96611XXXXXXX format");
  const international = value.slice(1);
  const localWithoutZero = value.slice(4);
  return [
    `_${international}`,
    `_00${international}`,
    `_0${localWithoutZero}`,
    `_${localWithoutZero}`,
  ].sort();
}
function splitPatterns(route: Route): string[] {
  return (route.did_pattern_match_list ?? route.did_pattern_match ?? "")
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .sort();
}
function active(route: Route): boolean {
  return String(route.out_of_service ?? "no").toLowerCase() !== "yes";
}
function wildcard(value: string): boolean {
  return value.startsWith("_") && /[XZN.!\[\]]/i.test(value.slice(1));
}
async function main(): Promise<void> {
  const expected = patternsFor(did);
  if (!/^\d{2,8}$/.test(ringGroup))
    throw new Error("Invalid ring group extension");
  const client = new GrandstreamClient();
  try {
    const trunkResult = await client.authenticatedRequest<{
      voip_trunk?: Trunk[];
    }>("listVoIPTrunk");
    const trunks = trunkResult.response?.voip_trunk;
    if (!Array.isArray(trunks)) throw new Error("Trunk response is incomplete");
    const trunk = trunks.find((item) => item.trunk_name === trunkName);
    if (!trunk) throw new Error(`Trunk not found: ${trunkName}`);
    const trunkIndex = Number(trunk.trunk_index);
    const routeResult = await client.authenticatedRequest<{
      inbound_route?: Route[];
      total_page?: number;
    }>("listInboundRoute");
    const snapshot = routeResult.response;
    if (
      !Array.isArray(snapshot?.inbound_route) ||
      Number(snapshot.total_page ?? 1) !== 1
    ) {
      throw new Error("Route snapshot incomplete; refusing to plan");
    }
    const routes = snapshot.inbound_route.filter(
      (r) => Number(r.trunk_index) === trunkIndex,
    );
    const direct = routes.filter((r) =>
      splitPatterns(r).some((p) => expected.includes(p)),
    );
    const activeDirect = direct.filter(active);
    const activeWildcards = routes.filter(
      (r) => active(r) && splitPatterns(r).some(wildcard),
    );
    const exact = activeDirect.filter(
      (r) =>
        r.destination_type === "ringgroup" &&
        String(r.ringgroup) === ringGroup &&
        JSON.stringify(splitPatterns(r)) === JSON.stringify(expected),
    );
    const assessment =
      activeDirect.length === 1 &&
      exact.length === 1 &&
      activeWildcards.length === 0
        ? "EXACT_ROUTE_EXISTS"
        : activeDirect.length || activeWildcards.length
          ? "REVIEW_REQUIRED"
          : "READY_FOR_CREATION_REVIEW";
    const details: RouteDetail[] = [];
    for (const route of direct) {
      const response = await client.authenticatedRequest<RouteDetail>(
        "getInboundRoute",
        { inbound_route: String(route.inbound_rt_index) },
      );
      if (!response.response?.inbound_routes)
        throw new Error(`Missing details for route ${route.inbound_rt_index}`);
      details.push(response.response);
    }
    const plan = {
      mode: "DRY_RUN_READ_ONLY",
      assessment,
      did,
      ringGroup,
      trunkName,
      trunkIndex,
      proposedName: `Bevatel-DID-${did.slice(-3)}`,
      expectedPatterns: expected,
      existingDirectRoutes: direct.map((r) => ({
        index: r.inbound_rt_index,
        name: r.inbound_rt_name,
        enabled: active(r),
        destination: r.destination_type,
        ringGroup: r.ringgroup,
        patterns: splitPatterns(r),
      })),
      activeWildcardRoutes: activeWildcards.map((r) => ({
        index: r.inbound_rt_index,
        patterns: splitPatterns(r),
      })),
      details: details.map((d) => ({
        index: d.inbound_routes?.inbound_rt_index,
        name: d.inbound_routes?.inbound_rt_name,
        ringGroup: d.inbound_routes?.ringgroup,
        patterns: (d.did_pattern_match ?? []).map((p) => p.did_pattern_match),
      })),
      writeRequestSent: false,
      note: "No add/update/delete request is issued. Verify carrier delivery separately.",
    };
    console.log(
      "[Grandstream DID provisioning plan]\n" + JSON.stringify(plan, null, 2),
    );
  } finally {
    await client.logout().catch(() => undefined);
  }
}
main().catch((error) => {
  console.error("[Grandstream DID provisioning plan failed]", error);
  process.exitCode = 1;
});
