import type { PrismaClient } from "../../../../generated/prisma/client";

export class ChannelCatalogRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findEnabled() {
    return this.prisma.channelProvider.findMany({
      where: {
        isEnabled: true,
      },
      orderBy: [
        { sortOrder: "asc" },
        { name: "asc" },
      ],
    });
  }

  async findByKey(key: string) {
    return this.prisma.channelProvider.findUnique({
      where: { key },
    });
  }
}