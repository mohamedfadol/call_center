import type { PrismaClient } from "../../../generated/prisma/client";
import { GrandstreamClient } from "./grandstream.client";

export async function readLiveTrunks(client: GrandstreamClient) {
  const result = await client.authenticatedRequest<{
    voip_trunk?: {
      trunk_index: string | number;
      trunk_name: string;
    }[];
    total_page?: number;
    total_item?: number;
  }>("listVoIPTrunk", {
    page: "1",
    item_num: "1000",
  });

  const body = result.response;
  const rows = body?.voip_trunk;
  if (
    !Array.isArray(rows) ||
    Number(body?.total_page ?? 1) !== 1 ||
    (body?.total_item !== undefined && Number(body.total_item) !== rows.length)
  )
    throw new Error("Incomplete SIP trunk inventory");
  const trunks = rows.map((r) => ({
    externalTrunkId: String(r.trunk_index),
    name: r.trunk_name,
  }));

  if (
    trunks.some(
      (t) =>
        !/^[1-9]\d{0,49}$/.test(t.externalTrunkId) ||
        typeof t.name !== "string" ||
        !t.name.trim() ||
        t.name.length > 100,
    ) ||
    new Set(trunks.map((t) => t.externalTrunkId)).size !== trunks.length ||
    new Set(trunks.map((t) => t.name.toLowerCase())).size !== trunks.length
  )
    throw new Error("Ambiguous SIP trunk inventory");
  return trunks;
}

export async function readAllLiveTrunks(client: GrandstreamClient) {
  const sip = (await readLiveTrunks(client)).map((t) => ({
    ...t,
    trunkType: "SIP" as const,
  }));
  const result = await client.authenticatedRequest<{
    analogtrunk?: {
      trunk_index: string | number;
      trunk_name: string;
      out_of_service?: string;
    }[];
    total_page?: number;
    total_item?: number;
  }>("listAnalogTrunk", {
    page: "1",
    item_num: "1000",
  });

  const body = result.response;
  if (
    !Array.isArray(body?.analogtrunk) ||
    Number(body.total_page ?? 1) !== 1 ||
    (body.total_item !== undefined &&
      Number(body.total_item) !== body.analogtrunk.length)
  )
    throw new Error("Incomplete analog trunk inventory");
  const analog = body.analogtrunk.map((t) => ({
    externalTrunkId: String(t.trunk_index),
    name: t.trunk_name,
    trunkType: "ANALOG" as const,
  }));
  if (
    analog.some(
      (t) =>
        !/^[1-9]\d{0,49}$/.test(t.externalTrunkId) ||
        typeof t.name !== "string" ||
        !t.name.trim() ||
        t.name.length > 100,
    ) ||
    new Set(analog.map((t) => t.externalTrunkId)).size !== analog.length
  )
    throw new Error("Invalid analog trunk inventory");
  const all = [...sip, ...analog];
  if (new Set(all.map((t) => t.name.toLowerCase())).size !== all.length)
    throw new Error("Ambiguous trunk names");
  return all;
}

export async function resolveOwnedTrunk(
  prisma: PrismaClient,
  pbxServerId: string,
  organizationId: string,
  trunkId: string,
  trunkKey: string | null,
) {
  if (!trunkKey || !pbxServerId || !trunkId)
    throw new Error("Explicit PBX and trunk mapping required");
  const row = await prisma.pbxTrunk.findFirst({
    where: {
      id: trunkId,
      pbxServerId,
      organizationId,
      trunkType: "SIP",
      enabled: true,
      name: trunkKey,
      server: {
        enabled: true,
      },
    },
  });

  if (!row || row.name !== trunkKey)
    throw new Error("Trunk is not assigned to this organization and PBX");
  return row;
}

export async function resolveScopedTrunkOrganization(
  prisma: PrismaClient,
  pbxServerId: string,
  names: readonly string[],
): Promise<string | null> {
  const supplied = [...new Set(names)];
  if (!pbxServerId || !supplied.length || supplied.some((n) => !n.trim()))
    return null;
  const rows = await prisma.pbxTrunk.findMany({
    where: {
      pbxServerId,
      enabled: true,
      server: {
        enabled: true,
      },
      name: { in: supplied },
    },
  });

  if (supplied.some((n) => rows.filter((r) => r.name === n).length !== 1))
    return null;
  const owners = new Set(rows.map((r) => r.organizationId));
  return owners.size === 1 ? rows[0].organizationId : null;
}
