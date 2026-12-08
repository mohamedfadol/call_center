import "dotenv/config";
import { GrandstreamClient } from "../src/modules/grandstream/grandstream.client";

type Trunk = { trunk_index: number | string; trunk_name: string };
type Route = {
  inbound_rt_index: number | string;
  trunk_index: number | string;
  inbound_rt_name?: string;
  did_pattern_match_list?: string;
  did_pattern_match?: string;
  destination_type?: string;
  ringgroup?: string;
  out_of_service?: string;
};

type InboundSnapshot = {
  inbound_route?: Route[];
  total_page?: number | string;
};
type TrunkSnapshot = { voip_trunk?: Trunk[]; total_page?: number | string };

function patternsFor(did: string): string[] {
  if (!/^\+96611\d{7}$/.test(did))
    throw new Error("Expected a Riyadh DID in +96611XXXXXXX format");
  const intl = did.slice(1);
  const local = did.slice(4);
  return [`_00${intl}`, `_0${local}`, `_${local}`, `_${intl}`];
}

function splitPatterns(route: Route): string[] {
  return (route.did_pattern_match_list || route.did_pattern_match || "")
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function hasWildcard(pattern: string): boolean {
  return pattern.startsWith("_") && /[XZN.!\[\]]/i.test(pattern.slice(1));
}

async function main(): Promise<void> {
  const [did = "+966114885181", ringGroup = "3000", trunkName = "STC_SIP"] =
    process.argv.slice(2);
  if (!/^\d{2,8}$/.test(ringGroup))
    throw new Error("Invalid ring group extension");
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(trunkName))
    throw new Error("Invalid trunk name");
  const expected = patternsFor(did);
  const client = new GrandstreamClient();
  try {
    const trunksResult =
      await client.authenticatedRequest<TrunkSnapshot>("listVoIPTrunk");
    if (
      !Array.isArray(trunksResult.response?.voip_trunk) ||
      Number(trunksResult.response?.total_page ?? 1) !== 1
    ) {
      throw new Error("Incomplete trunk snapshot");
    }
    const trunk = trunksResult.response.voip_trunk.find(
      (t) => t.trunk_name === trunkName,
    );
    if (!trunk) throw new Error(`Trunk not found: ${trunkName}`);
    const trunkIndex = Number(trunk.trunk_index);
    if (!Number.isSafeInteger(trunkIndex))
      throw new Error("Invalid trunk index");

    const routesResult =
      await client.authenticatedRequest<InboundSnapshot>("listInboundRoute");
    const snapshot = routesResult.response;
    if (
      !Array.isArray(snapshot?.inbound_route) ||
      Number(snapshot.total_page ?? 1) !== 1
    ) {
      throw new Error("Incomplete inbound route snapshot");
    }
    const scoped = snapshot.inbound_route.filter(
      (r) => Number(r.trunk_index) === trunkIndex,
    );
    const collisions = scoped.filter((r) => {
      const existing = splitPatterns(r);
      return existing.some((p) => expected.includes(p) || hasWildcard(p));
    });
    const active = collisions.filter(
      (r) => String(r.out_of_service ?? "no").toLowerCase() !== "yes",
    );
    const plan = {
      mode: "READ_ONLY_NO_PBX_WRITES",
      did,
      trunkName,
      trunkIndex,
      ringGroup,
      proposedName: `Bevatel-DID-${did.slice(-3)}`,
      proposedDidPatterns: expected,
      proposedDestination: {
        destination_type: "ringgroup",
        ringgroup: ringGroup,
      },
      assessment: active.length
        ? "REVIEW_EXISTING_ACTIVE_ROUTES"
        : "NO_ACTIVE_PATTERN_CONFLICTS_FOUND",
      activePotentialConflicts: active.map((r) => ({
        index: r.inbound_rt_index,
        name: r.inbound_rt_name ?? null,
        patterns: splitPatterns(r),
        destination: r.destination_type ?? null,
        ringGroup: r.ringgroup ?? null,
      })),
      disabledPotentialConflicts: collisions
        .filter((r) => !active.includes(r))
        .map((r) => ({
          index: r.inbound_rt_index,
          patterns: splitPatterns(r),
        })),
      writeRequestSent: false,
      nextStep:
        "Confirm documented addInboundRoute request schema for this firmware, then test on an approved nonproduction route. No changes were applied.",
    };
    console.log(
      "[Tiara Group DID creation plan]\n" + JSON.stringify(plan, null, 2),
    );
    if (active.length) process.exitCode = 2;
  } finally {
    await client.logout().catch(() => undefined);
  }
}

main().catch((error: unknown) => {
  console.error(
    "[Tiara Group DID plan failed]",
    error instanceof Error ? error.message : String(error),
  );
  process.exitCode = 1;
});
