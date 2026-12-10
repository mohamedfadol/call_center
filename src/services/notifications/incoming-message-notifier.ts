import {
  getAuthorization,
  hasPermission,
} from "../../modules/rbac/permission.service";
import { prisma } from "../../../shared/prisma";
import { NotificationType } from "../../../generated/prisma/enums";
import { notificationService } from "../../services/notifications/notification.service";

export type IncomingChannel = "WHATSAPP" | "FACEBOOK" | "INSTAGRAM";

type IncomingNotificationInput = {
  organizationId: string;
  conversationId: string;
  contactName: string;
  messageBody: string | null;
  messageType: string;
  channel: IncomingChannel;
};

export async function notifyIncomingMessage(
  input: IncomingNotificationInput,
): Promise<void> {
  const {
    organizationId,
    conversationId,
    contactName,
    messageBody,
    messageType,
    channel,
  } = input;

  const channelNames: Record<IncomingChannel, string> = {
    WHATSAPP: "WhatsApp",
    FACEBOOK: "Messenger",
    INSTAGRAM: "Instagram",
  };

  const conversation = await prisma.conversation.findFirst({
    where: { id: conversationId, organizationId },
    select: { assignedUserId: true, inbox: { select: { teamId: true } } },
  });
  if (!conversation) return;
  const assignment = await prisma.conversationAssignment.findFirst({
    where: { organizationId, conversationId },
  });
  const agentId = assignment ? assignment.agentId : conversation.assignedUserId;
  const teamId = assignment?.teamId ?? conversation.inbox?.teamId;
  const members = teamId
    ? await prisma.teamMember.findMany({
        where: { teamId, team: { organizationId } },
        select: { userId: true },
      })
    : [];
  const memberIds = new Set(members.map((m) => m.userId));
  const candidates = await prisma.user.findMany({
    where: {
      organizationId,
      status: "ACTIVE",
    },
    select: {
      id: true,
    },
  });

  const recipients: typeof candidates = [];
  for (const user of candidates) {
    const auth = await getAuthorization(user.id, organizationId);
    if (
      auth &&
      (hasPermission(auth, "conversations.view.organization") ||
        (hasPermission(auth, "conversations.view.own") &&
          agentId === user.id) ||
        (hasPermission(auth, "conversations.view.team") &&
          memberIds.has(user.id)))
    ) {
      recipients.push(user);
    }
  }

  const title = `New ${channelNames[channel]} message from ${contactName.trim() || "Unknown contact"}`;
  const body = (
    messageBody?.trim() || `New ${messageType.toLowerCase()} message`
  ).slice(0, 250);
  const results = await Promise.allSettled(
    recipients.map((user) =>
      notificationService.create({
        organizationId,
        userId: user.id,
        conversationId,
        type: NotificationType.NEW_MESSAGE,
        title,
        body,
      }),
    ),
  );

  const created = results.filter(
    (result) => result.status === "fulfilled",
  ).length;
  const failed = results.length - created;
  for (const result of results) {
    if (result.status === "rejected") {
      console.error("[Notifications] Creation failed:", result.reason);
    }
  }

  console.log("[Notifications] Incoming message processed:", {
    channel,
    conversationId,
    recipients: recipients.length,
    created,
    failed,
  });

  if (failed > 0) {
    throw new Error(`Failed to create ${failed} ${channel} notifications`);
  }
}
