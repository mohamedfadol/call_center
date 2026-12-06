import { prisma } from '../../../shared/prisma';
import { NotificationType } from '../../../generated/prisma/enums';
import { notificationService } from '../../services/notifications/notification.service';

export type IncomingChannel =
  | 'WHATSAPP'
  | 'FACEBOOK'
  | 'INSTAGRAM';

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
    WHATSAPP: 'WhatsApp',
    FACEBOOK: 'Messenger',
    INSTAGRAM: 'Instagram',
  };

  const recipients = await prisma.user.findMany({
    where: {
      organizationId,
      status: 'ACTIVE',
    },
    select: {
      id: true,
    },
  });

  const title = `New ${channelNames[channel]} message from ${contactName.trim() || 'Unknown contact'}`;
  const body = (messageBody?.trim() || `New ${messageType.toLowerCase()} message`).slice(0, 250);
  const results = await Promise.allSettled(
    recipients.map(user =>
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

  const created = results.filter(result => result.status === 'fulfilled').length;
  const failed = results.length - created;
  for (const result of results) {
    if (result.status === 'rejected') {
      console.error('[Notifications] Creation failed:', result.reason);
    }
  }

  console.log('[Notifications] Incoming message processed:', {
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