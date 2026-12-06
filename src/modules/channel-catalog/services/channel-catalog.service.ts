import { ChannelCatalogRepository } from "../repositories/channel-catalog.repository";

export class ChannelCatalogService {
  constructor(
    private readonly repository: ChannelCatalogRepository
  ) {}

  async getCatalog() {
    const channels = await this.repository.findEnabled();

    return channels.map((channel) => ({
      id: channel.id,
      key: channel.key,
      name: channel.name,
      description: channel.description,
      category: channel.category,

      logoUrl: channel.logoUrl,
      color: channel.color,

      isEnabled: channel.isEnabled,
      isSupported: channel.isSupported,
      isPopular: channel.isPopular,
      isNew: channel.isNew,

      sortOrder: channel.sortOrder,
      configSchema: channel.configSchema,
    }));
  }

  async getProvider(key: string) {
    const provider = await this.repository.findByKey(key);
    if (!provider || !provider.isEnabled) {
      return null;
    }

    return provider;
  }
}