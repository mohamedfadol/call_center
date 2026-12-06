import type { Request, Response } from "express";
import { ChannelCatalogService } from "../services/channel-catalog.service";

export class ChannelCatalogController {
  constructor(
    private readonly service: ChannelCatalogService
  ) {}

  getCatalog = async (_req: Request,res: Response): Promise<void> => {
    try {
      const channels = await this.service.getCatalog();

      res.status(200).json({
        success: true,
        message: "Channel catalog retrieved successfully",
        more_info: null,
        data: channels,
      });
    } catch (error) {
      console.error("[ChannelCatalog] getCatalog:", error);

      res.status(500).json({
        success: false,
        message: "Failed to retrieve channel catalog",
        more_info: null,
        data: null,
      });
    }
  };

  getProvider = async (req: Request,res: Response): Promise<void> => {
    try {
      const key = String(req.params.key || "").trim();

      if (!key) {
        res.status(400).json({
          success: false,
          message: "Provider key is required",
          data: null,
        });
        return;
      }

      const provider = await this.service.getProvider(key);
      if (!provider) {
        res.status(404).json({
          success: false,
          message: "Channel provider not found",
          data: null,
        });
        return;
      }

      res.status(200).json({
        success: true,
        message: "Channel provider retrieved successfully",
        more_info: null,
        data: {
          id: provider.id,
          key: provider.key,
          name: provider.name,
          description: provider.description,
          category: provider.category,
          logoUrl: provider.logoUrl,
          color: provider.color,
          isEnabled: provider.isEnabled,
          isSupported: provider.isSupported,
          isPopular: provider.isPopular,
          isNew: provider.isNew,
          sortOrder: provider.sortOrder,
          configSchema: provider.configSchema,
        },
      });
    } catch (error) {
      console.error("[ChannelCatalog] getProvider:", error);

      res.status(500).json({
        success: false,
        message: "Failed to retrieve channel provider",
        more_info: null,
        data: null,
      });
    }
  };
}