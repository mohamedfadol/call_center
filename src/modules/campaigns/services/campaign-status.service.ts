import prisma from "../../../../shared/prisma";

export async function refreshCampaignCounters(campaignId: string) {
  const grouped = await prisma.campaignRecipient.groupBy({
    by: ["status"],
    where: { campaignId },
    _count: { _all: true },
  });

  const counts = new Map(grouped.map((row) => [row.status, row._count._all]));
  const totalRecipients = grouped.reduce(
    (sum, row) => sum + row._count._all,
    0,
  );
  const queuedCount = counts.get("QUEUED") ?? 0;
  const sentCount = counts.get("SENT") ?? 0;
  const deliveredCount = counts.get("DELIVERED") ?? 0;
  const readCount = counts.get("READ") ?? 0;
  const failedCount = counts.get("FAILED") ?? 0;
  const skippedCount = counts.get("SKIPPED") ?? 0;
  const sendingCount = counts.get("SENDING") ?? 0;
  const finished =
    totalRecipients > 0 && queuedCount === 0 && sendingCount === 0;

  await prisma.campaign.update({
    where: { id: campaignId },
    data: {
      totalRecipients,
      queuedCount,
      sentCount,
      deliveredCount,
      readCount,
      failedCount,
      skippedCount,
      ...(finished ? { status: "COMPLETED", completedAt: new Date() } : {}),
    },
  });
}

export async function updateCampaignRecipientFromWhatsAppStatus(
  organizationId: string,
  externalMessageId: string,
  status: "SENT" | "DELIVERED" | "READ" | "FAILED",
  channelAccountId: string,
): Promise<boolean> {
  const recipient = await prisma.campaignRecipient.findFirst({
    where: {
      organizationId,
      externalMessageId,
      campaign: { organizationId, channelAccountId, channel: "WHATSAPP" },
    },
  });
  if (!recipient) return false;
  const allowed = {
    SENT: ["QUEUED", "SENDING"],
    DELIVERED: ["QUEUED", "SENDING", "SENT"],
    READ: ["QUEUED", "SENDING", "SENT", "DELIVERED"],
    FAILED: ["QUEUED", "SENDING", "SENT"],
  } as const;
  await prisma.campaignRecipient.updateMany({
    where: {
      id: recipient.id,
      organizationId,
      status: { in: [...allowed[status]] },
    },
    data: {
      status,
      ...(status === "SENT" ? { sentAt: new Date() } : {}),
      ...(status === "DELIVERED" ? { deliveredAt: new Date() } : {}),
      ...(status === "READ" ? { readAt: new Date() } : {}),
      ...(status === "FAILED" ? { failedAt: new Date() } : {}),
    },
  });
  await refreshCampaignCounters(recipient.campaignId);
  return true;
}
