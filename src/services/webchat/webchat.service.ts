import { prisma } from '../../../shared/prisma';

import {
  emitToConversation,
  emitToOrganization,
} from '../../realtime/socket';

import {getValidWebChatSession,} from './webchat-session.service';
async function ensureContactAndConversation( sessionId: string, organizationId: string) {
  const session = await getValidWebChatSession(sessionId,organizationId);
  if (session.contactId && session.conversationId) {
    const existingConversation =
      await prisma
        .conversation
        .findFirst({
          where: {
            id: session.conversationId,
            organizationId,
            channel: 'WEBCHAT',
          },
        });

    if (existingConversation) {
      const contact =
        await prisma
          .contact
          .findFirst({
            where: {
              id: session.contactId,
              organizationId,
            },
          });

      if (contact) {
        return {
          session,
          contact,
          conversation: existingConversation,
        };
      }
    }
  }

  const identity =
    await prisma
      .contactIdentity
      .findFirst({
        where: {
          organizationId,
          channel: 'WEBCHAT',
          externalId: session.visitorId,
        },
        include: {
          contact: true,
        },
      });

  let contact = identity?.contact;
  if (!contact) {
    contact =
      await prisma
        .contact
        .create({
          data: {
            organizationId,
            displayName: `Website Visitor ${session.visitorId.slice(0, 8)}`,
            status: 'ACTIVE',
            identities: {
              create: {
                organizationId,
                channel: 'WEBCHAT',
                externalId: session.visitorId,
                metadata: {
                  source: 'WEBCHAT',
                },
              },
            },
          },
        });
  }

  let conversation =
    await prisma
      .conversation
      .findFirst({
        where: {
          organizationId,
          contactId: contact.id,
          channel: 'WEBCHAT',
          status: {
            in: ['OPEN','PENDING',],
          },
        },

        orderBy: {
          createdAt: 'desc',
        },
      });

  let created = false;
  if (!conversation) {
    const inbox =
      await prisma
        .inbox
        .findFirst({
          where: {
            organizationId,
            status: 'ACTIVE',
            OR: [{channelAccountId: session.widget.channelAccountId,},{channelAccountId: null,},],
          },

          orderBy: {
            createdAt: 'asc',
          },
        });

    conversation =
      await prisma
        .conversation
        .create({
          data: {
            organizationId,
            contactId: contact.id,
            channelAccountId: session.widget.channelAccountId,
            inboxId: inbox?.id,
            channel: 'WEBCHAT',
            status: 'OPEN',
            priority: 'NORMAL',
            subject: 'Website Chat',
          },
        });

    await prisma
      .conversationEvent
      .create({
        data: {
          organizationId,
          conversationId: conversation.id,
          type: 'CREATED',
          metadata: {
            source: 'WEBCHAT',
            visitorId: session.visitorId,
          },
        },
      });

    created = true;
  }

  await prisma
    .webChatSession
    .update({
      where: {
        id: session.id,
      },

      data: {
        contactId: contact.id,
        conversationId: conversation.id,
        lastSeenAt: new Date(),
      },
    });

  if (created) {
    emitToOrganization(organizationId,'conversation.created',conversation,);
  }

  return {
    session,
    contact,
    conversation,
  };
}


export async function receiveWebChatMessage(
  sessionId: string,
  organizationId: string,
  body: string,
) {
  const cleanBody = body.trim();
  if (!cleanBody) {
    throw new Error('Message cannot be empty',);
  }

  const {session,contact,conversation,} = await ensureContactAndConversation(sessionId,organizationId,);
  const message =
    await prisma
      .$transaction(
        async transaction => {
          const createdMessage =
            await transaction
              .message
              .create({
                data: {
                  organizationId,
                  conversationId: conversation.id,
                  contactId: contact.id,
                  direction: 'INBOUND',
                  type: 'TEXT',
                  body: cleanBody,
                  status: 'RECEIVED',
                  metadata: {
                    provider: 'WEBCHAT',
                    visitorId: session.visitorId,
                    widgetId: session.widgetId,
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
                lastMessageAt: createdMessage.createdAt,
              },
            });

          await transaction
            .conversationEvent
            .create({
              data: {
                organizationId,
                conversationId: conversation.id,
                type: 'MESSAGE_RECEIVED',
                metadata: {
                  source: 'WEBCHAT',
                },
              },
            });

          return createdMessage;
        },
      );

  emitToOrganization(organizationId,'message.created',message);
  emitToConversation(conversation.id,'message.created',message);
  return {conversation,message};
}
 

export async function getWebChatMessages(
  sessionId: string,
  organizationId: string,
) {
  const session =
    await getValidWebChatSession(
      sessionId,
      organizationId,
    );

  if (!session.conversationId) {
    return [];
  }

  return prisma
    .message
    .findMany({
      where: {
        organizationId,
        conversationId: session.conversationId,
        direction: {
          in: ['INBOUND','OUTBOUND',],
        },
      },

      select: {
        id: true,
        direction: true,
        type: true,
        body: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },

      orderBy: {
        createdAt: 'asc',
      },

      take: 200,
    });
}