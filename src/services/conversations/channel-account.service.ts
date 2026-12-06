import { prisma } from '../../../shared/prisma';

import {
  ChannelAccountStatus,
  ChannelType,
} from '../../../generated/prisma/client';


export async function findActiveChannelAccount(organizationId: string,channel: ChannelType) 
{
  return prisma.channelAccount.findFirst({
    where: {
      organizationId,
      channel,
      status: ChannelAccountStatus.ACTIVE,
    },
    orderBy: {
      createdAt: 'asc',
    },
  });
}

export async function requireActiveChannelAccount(organizationId: string,channel: ChannelType,) 
{
  const channelAccount = await findActiveChannelAccount(organizationId,channel);
  if (!channelAccount) {
    throw new Error(
      `No active ${channel} channel account found for this organization`,
    );
  }
  return channelAccount;
}
 
export async function ensureConversationChannelAccount(conversationId: string) 
{
  let conversation = await prisma.conversation.findUnique({
      where: {
        id: conversationId,
      },

      include: {
        channelAccount: true,
        contact: {
          include: {
            identities: true,
          },
        },
        inbox: true,
      },
    });

  if (!conversation) {
    throw new Error('Conversation not found',);
  }

  if (conversation.channelAccountId && conversation.channelAccount) 
  {
    return conversation;
  }
 
  const channelAccount = await requireActiveChannelAccount(conversation.organizationId,conversation.channel);

  conversation =
    await prisma.conversation.update({
      where: {
        id: conversation.id,
      },
      data: {
        channelAccountId: channelAccount.id,
      },
      include: {
        channelAccount: true,
        contact: {
          include: {
            identities: true,
          },
        },
        inbox: true,
      },
    });

  console.log('Conversation channel account repaired:',
    {
      conversationId: conversation.id,
      channel: conversation.channel,
      channelAccountId: conversation.channelAccountId,
      channelAccountName: conversation.channelAccount?.name,
    },
  );


  return conversation;
}