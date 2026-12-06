import { prisma } from '../../../shared/prisma';

export class UnreadService {
  async markConversationAsRead(
    organizationId: string,
    userId: string,
    conversationId: string,
  ) {
    const conversation = await prisma.conversation.findFirst({
      where: {
        id: conversationId,
        organizationId,
      },
      select: {
        id: true,
      },
    });

    if (!conversation) {
      throw Object.assign(
        new Error('Conversation was not found.'),
        {
          statusCode: 404,
          code: 'CONVERSATION_NOT_FOUND',
        },
      );
    }

    await prisma.conversationRead.upsert({
        where: {
            conversationId_userId: {
                conversationId,
                userId,
            },
        },
        create: {
            organizationId,
            conversationId,
            userId,
            readAt: new Date(),
        },
        update: {
            readAt: new Date(),
        },
    });

    return {
      conversationId,
      unreadCount: 0,
    };
  }

  async getConversationUnreadCount(
    organizationId: string,
    userId: string,
    conversationId: string,
  ): Promise<number> {
    const conversation = await prisma.conversation.findFirst({
      where: {
        id: conversationId,
        organizationId,
      },
      select: {
        id: true,
        reads: {
          where: { userId },
          select: { readAt: true },
          take: 1,
        },
      },
    });

    if (!conversation) {
      throw Object.assign(
        new Error('Conversation was not found.'),
        {
          statusCode: 404,
          code: 'CONVERSATION_NOT_FOUND',
        },
      );
    }

    const lastReadAt = conversation.reads[0]?.readAt;

    return prisma.message.count({
      where: {
        organizationId,
        conversationId,
        direction: 'INBOUND',
        ...(lastReadAt ? { createdAt: { gt: lastReadAt } } : {}),
      },
    });
  }

  async getUnreadCounts(organizationId: string, userId: string) {
    const conversations = await prisma.conversation.findMany({
      where: { organizationId },
      select: { 
        id: true, 
        channelAccountId: true, 
        reads: { where: { userId }, 
        select: { readAt: true }, 
        take: 1 } 
      },
    });
    const counts: { 
      conversationId: string; 
      channelAccountId: string | null; 
      unreadCount: number 
    }[] = [];
     
    for (let i = 0; i < conversations.length; i += 10) {
      counts.push(...await Promise.all(conversations.slice(i, i + 10).map(async c => ({
        conversationId: c.id, 
        channelAccountId: c.channelAccountId,
        unreadCount: await prisma.message.count({ 
          where: { 
            organizationId, 
            conversationId: c.id, 
            direction: 'INBOUND', 
            ...(c.reads[0] ? { createdAt: { gt: c.reads[0].readAt } } : {}) 
          } 
        }),
      }))
    ));
    }
    const channels = new Map<string, { 
      channelAccountId: string; 
      unreadConversations: number; 
      unreadMessages: number 
    }>();

    for (const c of counts) {
      if (!c.channelAccountId || !c.unreadCount) continue;
      const row = channels.get(c.channelAccountId) ?? { channelAccountId: c.channelAccountId, unreadConversations: 0, unreadMessages: 0 };
      row.unreadConversations++; 
      row.unreadMessages += c.unreadCount;
      channels.set(c.channelAccountId, row);
    }
    return { 
      totalUnread: counts.reduce(
      (n,c) => n+c.unreadCount,0), 
      totalUnreadConversations: counts.filter(c=>c.unreadCount>0).length, 
      conversations: counts, 
      channelAccounts: [...channels.values()] 
    };
  }
}
export const unreadService = new UnreadService();
