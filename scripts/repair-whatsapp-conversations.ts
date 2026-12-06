import 'dotenv/config';

import { prisma } from '../shared/prisma';

import {
    ChannelAccountStatus,
    ChannelType,
} from '../generated/prisma/client';
 
  
import {
    withDatabaseRetry,
} from '../src/utils/database-retry';

const BATCH_SIZE = 50;

async function main() {
    console.log('========================================');
    console.log('REPAIR WHATSAPP CONVERSATIONS');
    console.log('========================================');

    let repaired = 0;
    let skipped = 0;
    let failed = 0;
    let total = 0;
    let cursor: string | undefined;
    while (true) { 
        const conversations = await withDatabaseRetry(
            () =>
                prisma.conversation.findMany({
                    where: {
                        channel: ChannelType.WHATSAPP,
                        channelAccountId: null,
                    },
                    include: {
                        contact: true,
                    },
                    orderBy: {
                        id: 'asc',
                    },
                    take: BATCH_SIZE,
                    ...(cursor ? {cursor: { id: cursor }, skip: 1} : {}),
                }),
            {
                attempts: 2,
                baseDelayMs: 300,
            },
        );

        if (conversations.length === 0) {
            break;
        }
        cursor = conversations[conversations.length - 1].id;
        console.log(`\nProcessing batch of ${conversations.length} conversations`,);
        for (const conversation of conversations) {
            total++;

            try {
                console.log('\n-----------------------------');
                console.log('Conversation:', conversation.id);
                console.log('Contact:', conversation.contact?.displayName ?? conversation.contactId,);
                const channelAccount = await withDatabaseRetry(
                    () =>
                        prisma.channelAccount.findFirst({
                            where: {
                                organizationId: conversation.organizationId,
                                channel: ChannelType.WHATSAPP,
                                status: ChannelAccountStatus.ACTIVE,
                            },
                            orderBy: {
                                createdAt: 'asc',
                            },
                        }),
                    {
                        attempts: 2,
                        baseDelayMs: 300,
                    },
                );

                if (!channelAccount) {
                    console.log('❌ No active WhatsApp ChannelAccount found',);
                    skipped++;
                    continue;
                }
                console.log('Using channel:',channelAccount.name,);
                console.log('Channel account ID:',channelAccount.id,);
                const inbox = await withDatabaseRetry(
                    () =>
                        prisma.inbox.findFirst({
                            where: {
                                organizationId: conversation.organizationId,
                                channelAccountId: channelAccount.id,
                                status: 'ACTIVE',
                            },
                        }),
                    {
                        attempts: 2,
                        baseDelayMs: 300,
                    },
                );
 
                const result =
                    await prisma.conversation.updateMany({
                        where: {
                            id: conversation.id,
                            organizationId: conversation.organizationId,
                            channel: ChannelType.WHATSAPP,
                            channelAccountId: null,
                        },
                        data: {
                            channelAccountId: channelAccount.id,
                            ...(inbox && !conversation.inboxId ? {inboxId: inbox.id} : {}),
                        },
                    });

                if (result.count === 0) {
                    console.log('⚠️ Conversation already assigned or changed',);
                    skipped++;
                    continue;
                }

                repaired++;
                console.log('✅ Conversation repaired successfully',);
            } catch (error) {
                failed++;
                console.error(`❌ Failed to repair conversation ${conversation.id}`,error,);
                continue;
            }
        }

        if (conversations.length < BATCH_SIZE) {
            break;
        }
    }

    console.log('\n========================================');
    console.log('REPAIR FINISHED');
    console.log('========================================');

    console.log({
        total,
        repaired,
        skipped,
        failed,
    });

    if (failed > 0) {
        process.exitCode = 1;
    }
}

async function mainOldest() {
    console.log('========================================',);
    console.log('REPAIR WHATSAPP CONVERSATIONS',);
    console.log('========================================',);

    const conversations =
        await prisma.conversation.findMany({
            where: {
                channel: ChannelType.WHATSAPP,
                channelAccountId: null,
            },
            include: {
                contact: true,
            },
        });
    console.log(`Found ${conversations.length} WhatsApp conversations without channel account`,);

    if (conversations.length === 0) {
        console.log('Nothing to repair ✅',);
        return;
    }
 
    for (const conversation of conversations ) {
        console.log('',);
        console.log('Conversation:',conversation.id,);
        console.log('Contact:', conversation.contact ?.displayName ?? conversation.contactId, );

        const channelAccount =
            await prisma.channelAccount.findFirst({
                where: {
                    organizationId: conversation.organizationId,
                    channel: ChannelType.WHATSAPP,
                    status: ChannelAccountStatus.ACTIVE,
                },
                orderBy: {
                    createdAt: 'asc',
                },
            });


        if (!channelAccount) {
            console.log('❌ No active WhatsApp ChannelAccount found',);
            continue;
        }

        console.log('Using channel:',channelAccount.name,);
        console.log('Channel account ID:',channelAccount.id,);

        const inbox =
            await prisma.inbox.findFirst({
                where: {
                    organizationId: conversation.organizationId,
                    channelAccountId: channelAccount.id,
                    status: 'ACTIVE',
                },
            });

        await prisma.conversation.update({
            where: {
                id: conversation.id,
            },

            data: {
                channelAccountId: channelAccount.id,
                ...(inbox && !conversation.inboxId
                    ? {
                          inboxId: inbox.id,
                      }
                    : {}),
            },
        });
        console.log('✅ Conversation repaired',);
    }

    console.log('',);
    console.log('========================================',);
    console.log('REPAIR FINISHED',);
    console.log('========================================',);
}


main()
    .catch((error) => {
        console.error('Repair failed:', error);
        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
