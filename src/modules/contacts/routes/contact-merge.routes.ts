import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../../../shared/prisma";
import { requirePermission } from "../../rbac/permission.middleware";
export const contactMergeRouter = Router();
const guards = [
  requirePermission("contacts.view"),
  requirePermission("contacts.update"),
  requirePermission("conversations.view.organization"),
  requirePermission("campaigns.view"),
];
contactMergeRouter.post("/merge", ...guards, async (req, res, next) => {
  const parsed = z
    .object({ sourceId: z.string().uuid(), targetId: z.string().uuid() })
    .strict()
    .safeParse(req.body);
  if (!parsed.success || parsed.data.sourceId === parsed.data.targetId) {
    res
      .status(422)
      .json({ success: false, message: "Select two different contacts" });
    return;
  }
  const { sourceId, targetId } = parsed.data;
  const { organizationId, userId } = res.locals.authorization;
  try {
    const result = await prisma.$transaction(
      async (tx) => {
        const contacts = await tx.contact.findMany({
          where: { organizationId, id: { in: [sourceId, targetId] } },
        });
        const source = contacts.find((c) => c.id === sourceId),
          target = contacts.find((c) => c.id === targetId);
        if (!source || !target) return "NOT_FOUND"; 
        if (
          await tx.campaignRecipient.count({
            where: { contactId: { in: [sourceId, targetId] } },
          })
        )
          return "CAMPAIGN_HISTORY";
        if (source.status !== "ACTIVE" || target.status !== "ACTIVE")
          return "INACTIVE";
        if (source.phone && target.phone && source.phone !== target.phone)
          return "PHONE_CONFLICT";
        if (
          source.email &&
          target.email &&
          source.email.toLowerCase() !== target.email.toLowerCase()
        )
          return "EMAIL_CONFLICT";
        const labels = await tx.contactLabel.findMany({
          where: { organizationId, contactId: sourceId },
        });
        for (const label of labels)
          await tx.contactLabel.upsert({
            where: {
              contactId_labelId: {
                contactId: targetId,
                labelId: label.labelId,
              },
            },
            create: {
              organizationId,
              contactId: targetId,
              labelId: label.labelId,
            },
            update: {},
          });
        await tx.contactLabel.deleteMany({
          where: { organizationId, contactId: sourceId },
        });
        await tx.contactIdentity.updateMany({
          where: { organizationId, contactId: sourceId },
          data: { contactId: targetId },
        });
        await tx.conversation.updateMany({
          where: { organizationId, contactId: sourceId },
          data: { contactId: targetId },
        });
        await tx.message.updateMany({
          where: { organizationId, contactId: sourceId },
          data: { contactId: targetId },
        });
        await tx.webChatSession.updateMany({
          where: { organizationId, contactId: sourceId },
          data: { contactId: targetId },
        });
        await tx.contactCrmNote.updateMany({
          where: { contactId: sourceId },
          data: { contactId: targetId },
        });
        await tx.contactCrmActivity.updateMany({
          where: { contactId: sourceId },
          data: { contactId: targetId },
        });
        const marketingConsent =
          source.marketingConsent === "OPTED_OUT" ||
          target.marketingConsent === "OPTED_OUT"
            ? "OPTED_OUT"
            : source.marketingConsent === "OPTED_IN" &&
                target.marketingConsent === "OPTED_IN"
              ? "OPTED_IN"
              : "UNKNOWN";
        await tx.contact.update({
          where: { id: targetId },
          data: {
            phone: target.phone ?? source.phone,
            email: target.email ?? source.email,
            company: target.company ?? source.company,
            firstName: target.firstName ?? source.firstName,
            lastName: target.lastName ?? source.lastName,
            marketingConsent,
            marketingConsentAt: new Date(),
          },
        });
        await tx.contactCrmActivity.create({
          data: {
            contactId: targetId,
            actorId: userId,
            kind: "CONTACT_MERGED",
            detail: JSON.stringify({
              sourceId,
              displayName: source.displayName,
              phone: source.phone,
              email: source.email,
              company: source.company,
              bio: source.bio,
              attributes: source.attributes,
              marketingConsent: source.marketingConsent,
            }),
          },
        });
        await tx.contactFollowUp.updateMany({
          where: { organizationId, contactId: sourceId },
          data: { contactId: targetId },
        });
        await tx.contact.delete({ where: { id: sourceId } });
        return "OK";
      },
      { isolationLevel: "Serializable" },
    );
    res
      .status(result === "OK" ? 200 : result === "NOT_FOUND" ? 404 : 409)
      .json({
        success: result === "OK",
        message: result,
        data: result === "OK" ? { id: targetId } : null,
      });
  } catch (e) {
    next(e);
  }
});
