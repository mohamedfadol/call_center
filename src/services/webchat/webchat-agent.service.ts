import { prisma } from '../../../shared/prisma';
import {
  emitToConversation,
  emitToOrganization,
} from '../../realtime/socket';


export async function sendAgentWebChatMessage(
  organizationId: string,
  userId: string,
  conversationId: string,
  body: string,
) {
  const cleanBody = body.trim();
  if (!cleanBody) {
    throw new Error('Message cannot be empty',);
  }

  const conversation =
    await prisma
      .conversation
      .findFirst({
        where: {
          id: conversationId,
          organizationId,
          channel: 'WEBCHAT',
        },

        include: {
          contact: true,
        },
      });

  if (!conversation) {
    throw new Error('WebChat conversation not found',);
  }

  if (conversation.contact.status === 'BLOCKED') throw new Error('Contact is blocked');
  const message =
    await prisma
      .$transaction(
        async transaction => {
          const created =
            await transaction
              .message
              .create({
                data: {
                  organizationId,
                  conversationId: conversation.id,
                  contactId: conversation.contactId,
                  senderUserId: userId,
                  direction: 'OUTBOUND',
                  type: 'TEXT',
                  body: cleanBody,
                  status: 'SENT',
                  metadata: {
                    provider: 'WEBCHAT',
                  },
                },
              });

          await transaction
            .conversation
            .update({
              where: {
                id: conversation.id,
              },
              data: {
                lastMessageAt: created.createdAt,
              },
            });

          await transaction
            .conversationEvent
            .create({
              data: {
                organizationId,
                conversationId: conversation.id,
                actorUserId: userId,
                type: 'MESSAGE_SENT',
                metadata: {
                  provider: 'WEBCHAT',
                },
              },
            });
          return created;
        },
      );

  emitToOrganization(organizationId,'message.created',message,);
  emitToConversation(conversationId,'message.created',message,);
  return message;
} 