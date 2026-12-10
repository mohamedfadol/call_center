import { prisma } from "../../../../shared/prisma";
import { AppError } from "../../../middleware/app-error";
export async function assertContactNotBlocked(
  organizationId: string,
  contactId: string,
) {
  const contact = await prisma.contact.findFirst({
    where: { organizationId, id: contactId },
    select: { status: true },
  });
  if (!contact || contact.status === "BLOCKED")
    throw new AppError(
      "Contact unavailable or blocked",
      403,
      "CONTACT_BLOCKED",
    );
}
export async function assertRecipientNotBlocked(
  organizationId: string,
  channel: "WHATSAPP" | "FACEBOOK" | "INSTAGRAM",
  recipientId: string,
) {
  const digits = recipientId.replace(/[^0-9]/g, "");
  const variants =
    channel === "WHATSAPP"
      ? [recipientId, digits, "+" + digits]
      : [recipientId];
  const blocked = await prisma.contact.findFirst({
    where: {
      organizationId,
      status: "BLOCKED",
      OR: [
        {
          identities: {
            some: {
              organizationId,
              channel,
              OR: [
                { externalId: { in: variants } },
                ...(channel === "WHATSAPP"
                  ? [{ phone: { in: variants } }]
                  : []),
              ],
            },
          },
        },
        ...(channel === "WHATSAPP" ? [{ phone: { in: variants } }] : []),
      ],
    },
    select: { id: true },
  });
  if (blocked) throw new AppError("Contact is blocked", 403, "CONTACT_BLOCKED");
}

export async function assertWhatsAppAccountRecipient(
  organizationId: string,
  phoneNumberId: string,
  recipientId: string,
) {
  if (!organizationId || !phoneNumberId)
    throw new AppError("Missing account scope", 403);
  const account = await prisma.channelAccount.findFirst({
    where: {
      organizationId,
      phoneNumberId,
      channel: "WHATSAPP",
      status: "ACTIVE",
    },
    select: { id: true },
  });
  if (!account) throw new AppError("Account unavailable", 403);
  await assertRecipientNotBlocked(organizationId, "WHATSAPP", recipientId);
}
