import type { PrismaClient } from "../../../generated/prisma/client";
import { resolveScopedTrunkOrganization } from "./grandstream-trunk-ownership.service";

export interface OwnershipEvidence {
  trunkNames?: readonly string[];
  agentExtensions?: readonly string[];
  groupExtensions?: readonly string[];
  did?: string;
}
export type OwnershipResult =
  | { organizationId: string; status: "RESOLVED" }
  | { organizationId: null; status: "UNMAPPED" | "CONFLICT" };

export class GrandstreamOrganizationResolver {
  constructor(private readonly prisma: PrismaClient) {}

  async resolve(
    pbxServerId: string,
    evidence: OwnershipEvidence,
  ): Promise<OwnershipResult> {
    const unmapped: OwnershipResult = {
      organizationId: null,
      status: "UNMAPPED",
    };
    const conflict: OwnershipResult = {
      organizationId: null,
      status: "CONFLICT",
    };
    const server = await this.prisma.pbxServer.findFirst({
      where: { id: pbxServerId, enabled: true },
      select: { id: true },
    });
    if (!server) return unmapped;
    const owners = new Set<string>();
    const trunks = [...new Set(evidence.trunkNames ?? [])];

    if (trunks.length) {
      const owner = await resolveScopedTrunkOrganization(
        this.prisma,
        pbxServerId,
        trunks,
      );
      if (!owner) return unmapped;
      owners.add(owner);
    }

    for (const extension of new Set(evidence.agentExtensions ?? [])) {
      const rows = await this.prisma.sipAgentExtension.findMany({
        where: { extension, enabled: true, sipConnection: { pbxServerId } },
        select: {
          organizationId: true,
          sipConnection: { select: { organizationId: true } },
          user: { select: { organizationId: true } },
        },
      });
      if (!rows.length) return unmapped;
      if (rows.length !== 1) return conflict;
      const row = rows[0];
      if (
        row.organizationId !== row.sipConnection.organizationId ||
        row.organizationId !== row.user.organizationId
      )
        return conflict;
      owners.add(row.organizationId);
    }

    for (const extension of new Set(evidence.groupExtensions ?? [])) {
      const rows = await this.prisma.pbxRingGroup.findMany({
        where: { extension, pbxServerId, enabled: true },
        select: { organizationId: true },
      });
      if (!rows.length) return unmapped;
      if (rows.length !== 1) return conflict;
      owners.add(rows[0].organizationId);
    }

    if (evidence.did !== undefined) {
      const rows = await this.prisma.pbxPhoneNumber.findMany({
        where: {
          phoneNumber: evidence.did,
          enabled: true,
          pbxTrunk: { pbxServerId, enabled: true, trunkType: "SIP" },
          ringGroup: { pbxServerId, enabled: true },
        },
        select: {
          organizationId: true,
          pbxTrunk: { select: { organizationId: true, name: true } },
          ringGroup: { select: { organizationId: true } },
        },
      });
      if (!rows.length) return unmapped;
      if (rows.length !== 1) return conflict;
      const row = rows[0];
      if (
        !row.pbxTrunk ||
        row.organizationId !== row.pbxTrunk.organizationId ||
        row.organizationId !== row.ringGroup.organizationId ||
        (trunks.length && !trunks.includes(row.pbxTrunk.name))
      )
        return conflict;
      owners.add(row.organizationId);
    }

    if (owners.size > 1) return conflict;

    const organizationId = [...owners][0];
    return organizationId ? { organizationId, status: "RESOLVED" } : unmapped;
  }
}
