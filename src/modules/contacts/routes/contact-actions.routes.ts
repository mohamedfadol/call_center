import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../../../shared/prisma";
import { requirePermission } from "../../rbac/permission.middleware";
import { hasPermission } from "../../rbac/permission.service";
export const contactActionsRouter = Router();
contactActionsRouter.get(
  "/:id/actions",
  requirePermission("contacts.view"),
  async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const a = res.locals.authorization;
    const contact = await prisma.contact.findFirst({
      where: { id, organizationId: a.organizationId },
      select: { phone: true, status: true },
    });
    if (!contact) {
      res.status(404).json({ success: false, message: "Contact not found" });
      return;
    }
    const active = contact.status === "ACTIVE";
    const message = active && hasPermission(a, "conversations.reply");
    const accounts = message
      ? await prisma.channelAccount.findMany({
          where: {
            organizationId: a.organizationId,
            channel: "WHATSAPP",
            status: "ACTIVE",
          },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
          take: 100,
        })
      : [];
    res.json({
      success: true,
      data: {
        call: active && hasPermission(a, "sip.view.own"),
        message,
        accounts,
      },
    });
  },
);
contactActionsRouter.use(
  (
    err: unknown,
    _req: import("express").Request,
    res: import("express").Response,
    next: import("express").NextFunction,
  ) => {
    if (err instanceof z.ZodError) {
      res
        .status(422)
        .json({
          success: false,
          message: "Validation failed",
          errors: err.flatten(),
        });
      return;
    }
    next(err);
  },
);
