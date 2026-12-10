import type { PrismaClient } from "../../../generated/prisma/client";
import type { Queue } from "bullmq";
import {
  GrandstreamConfigService,
  type ConfigJobPayload,
} from "./grandstream-config.service";

export class GrandstreamInboundService {
  private readonly config: GrandstreamConfigService;
  constructor(
    private readonly db: PrismaClient,
    queue: Queue<ConfigJobPayload>,
  ) {
    this.config = new GrandstreamConfigService(db, queue);
  }
  list(organizationId: string) {
    return this.db.pbxPhoneNumber.findMany({
      where: { organizationId },
      include: {
        ringGroup: { select: { id: true, name: true, extension: true } },
      },
      orderBy: { createdAt: "desc" },
    });
  }
  save(input: {
    organizationId: string;
    phoneNumber: string;
    ringGroupId: string;
    trunkKey?: string | null;
    enabled?: boolean;
  }) {
    return this.config.upsertPhoneNumber(input);
  }
  reconcilePending(limit?: number) {
    return this.config.reconcilePendingConfigJobs(limit);
  }
}
