import type { PrismaClient } from "../../../generated/prisma/client";
import type { GrandstreamCallEvent } from "./grandstream.events.types";
import type { PbxEventContext } from "./grandstream-connection-manager";
import { GrandstreamEventCorrelation } from "./grandstream-event-correlation";
import { GrandstreamOrganizationResolver } from "./grandstream-organization-resolver";

export class GrandstreamEventOwnership {
  private readonly states = new Map<string, GrandstreamEventCorrelation>();
  private readonly resolver: GrandstreamOrganizationResolver;
  constructor(private readonly prisma: PrismaClient) {
    this.resolver = new GrandstreamOrganizationResolver(prisma);
  }
  async observe(context: PbxEventContext, event: GrandstreamCallEvent) {
    const id = context.pbxServerId;
    let state = this.states.get(id);
    if (!state) {
      state = new GrandstreamEventCorrelation();
      this.states.set(id, state);
    }
    const call = state.observe(event);
    if (!call) return null;
    const extensions = [...call.extensions];
    const agents = await this.prisma.sipAgentExtension.findMany({
      where: {
        extension: { in: extensions },
        enabled: true,
        sipConnection: { pbxServerId: id },
      },
      select: { extension: true },
    });
    const mapped = [...new Set(agents.map((a) => a.extension))];
    const unmappedExtensions = extensions.filter((e) => !mapped.includes(e));
    const ownership = await this.resolver.resolve(id, {
      trunkNames: [...call.trunkNames],
      agentExtensions: mapped,
      groupExtensions: [...call.groupCandidates],
    });

    return {
      pbxServerId: id,
      rootLinkedId: call.rootLinkedId,
      ownership,
      mappedExtensions: mapped,
      unmappedExtensions,
      trunkNames: [...call.trunkNames],
      groupExtensions: [...call.groupCandidates],
      direction:
        call.inbound === call.outbound
          ? "UNKNOWN"
          : call.inbound
            ? "INBOUND"
            : "OUTBOUND",
    };
  }
}
