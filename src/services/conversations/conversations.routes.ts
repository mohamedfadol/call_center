import { Router } from 'express';

import { prisma } from '../../../shared/prisma';
import {authMiddleware,} from '../../../shared/auth';

import {
    ChannelType,
    ConversationEventType,
    ConversationStatus,
} from '../../../generated/prisma/client';

import {requireActiveChannelAccount,} from './channel-account.service';

const router = Router();
router.use(authMiddleware,);
 
function getOrganizationId(request: any,): string | null 
{
    return (request.user ?.organizationId ?? null);
}

router.get('/',
    async (request: any, response) => {
        try {
            const organizationId = getOrganizationId(request);
            if (!organizationId) {
                return response
                    .status(401)
                    .json({
                        success: false,
                        message: 'Organization not found in authenticated user',
                    });
            }

            const channelQuery = request.query.channel as | ChannelType | undefined;
            const statusQuery = request.query.status as | ConversationStatus| undefined;
            const conversations =
                await prisma.conversation.findMany({
                    where: {
                        organizationId,
                        ...(channelQuery ? {channel: channelQuery,} : {}),
                        ...(statusQuery? {status: statusQuery,}: {}),
                    },
                    include: {
                        contact: true,
                        channelAccount: {
                            select: {
                                id: true,
                                name: true,
                                channel: true,
                                phoneNumberId: true,
                                status: true,
                            },
                        },
                        inbox: true,
                        assignedUser: {
                            select: {
                                id: true,
                                name: true,
                                email: true,
                            },
                        },
                        messages: {
                            orderBy: {
                                createdAt: 'desc',
                            },
                            take: 1,
                        },
                        labels: {
                            include: {
                                label: true,
                            },
                        },
                    },

                    orderBy: [{lastMessageAt: 'desc',}, {createdAt: 'desc',},],
                });

            return response
                .status(200)
                .json({
                    success: true,
                    data: {conversations,},
                });
        } catch (error) {
            console.error('GET conversations error:', error,);
            return response
                .status(500)
                .json({
                    success: false,
                    message: 'Failed to load conversations',
                });
        }
    },
);

router.get('/:id',
    async (request: any, response) => {
        try {
            const organizationId = getOrganizationId(request);
            if (!organizationId) {
                return response
                    .status(401)
                    .json({
                        success: false,
                        message: 'Unauthorized',
                    });
            }

            const conversation =
                await prisma.conversation.findFirst({
                    where: {
                        id: request.params.id,
                        organizationId,
                    },
                    include: {
                        contact: {
                            include: {
                                identities: true,
                            },
                        },
                        channelAccount: {
                            select: {
                                id: true,
                                name: true,
                                channel: true,
                                phoneNumberId: true,
                                pageId: true,
                                instagramAccountId: true,
                                status: true,
                            },
                        },
                        inbox: true,
                        assignedUser: {
                            select: {
                                id: true,
                                name: true,
                                email: true,
                            },
                        },
                        messages: {
                            orderBy: {
                                createdAt: 'asc',
                            },
                            include: {
                                senderUser: {
                                    select: {
                                        id: true,
                                        name: true,
                                        email: true,
                                    },
                                },
                            },
                        },
                        events: {
                            orderBy: {
                                createdAt: 'asc',
                            },
                        },

                        activities: {
                            orderBy: {
                                createdAt: 'asc',
                            },
                        },

                        labels: {
                            include: {
                                label: true,
                            },
                        },
                    },
                });

            if (!conversation) {
                return response
                    .status(404)
                    .json({
                        success: false,
                        message: 'Conversation not found',
                    });
            }
             
        const hiddenEventTypes = new Set([
            'MESSAGE_RECEIVED',
            'MESSAGE_SENT',
            'NOTE_ADDED',
        ]);

        const eventActivities = conversation.events
            .filter(event => !hiddenEventTypes.has(event.type))
            .map(event => ({
                id: `event:${event.id}`,
                conversationId: event.conversationId,
                type: event.type,
                actorId: event.actorUserId,
                actorName: 'System',
                reason: event.reason,
                metadata: {
                    ...(event.metadata &&
                    typeof event.metadata === 'object' &&
                    !Array.isArray(event.metadata) ? event.metadata : {}),
                    previousStatus: event.fromStatus,
                    newStatus: event.toStatus,
                    fromStatus: event.fromStatus,
                    toStatus: event.toStatus,
                },
                createdAt: event.createdAt,
            }));
 
        const unmatchedActivities = conversation.activities.filter(activity =>
            !conversation.events.some(event => event.type === activity.type && event.actorUserId === activity.actorId &&
                Math.abs(new Date(event.createdAt).getTime() - new Date(activity.createdAt).getTime()) < 2000
            )
        );
 
        const timelineActivities = [
            ...eventActivities,
            ...unmatchedActivities,
        ].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

        console.log('[Conversation Timeline]', {
            conversationId: conversation.id,
            eventsCount: conversation.events.length,
            storedActivitiesCount: conversation.activities.length,
            returnedActivitiesCount: timelineActivities.length,
        });
 
        response.setHeader('Cache-Control', 'no-store');
        return response
            .status(200)
            .json({
                success: true,
                data: {
                    ...conversation,
                    activities: timelineActivities,
                },
            });

        } catch (error) {
            console.error('GET conversation error:', error,);

            return response
                .status(500)
                .json({
                    success: false,
                    message: 'Failed to load conversation',
                });
        }
    },
);


router.post('/contact/:contactId',
    async (request: any, response) => {
        try {
            const organizationId = getOrganizationId(request,);
            if (!organizationId) {
                return response
                    .status(401)
                    .json({
                        success: false,
                        message: 'Unauthorized',
                    });
            }

            const {channel,subject,} = request.body; 
            if (!channel) {
                return response
                    .status(422)
                    .json({
                        success: false,
                        message: 'channel is required',
                    });
            }

            if (!Object.values(ChannelType).includes(channel)) {
                return response
                    .status(422)
                    .json({
                        success: false,
                        message: 'Invalid channel',
                    });
            }

            const contact =
                await prisma.contact.findFirst({
                    where: {
                        id: request.params.contactId,
                        organizationId,
                    },
                });

            if (!contact) {
                return response
                    .status(404)
                    .json({
                        success: false,
                        message: 'Contact not found',
                    });
            }

            let channelAccount;
            try {
                channelAccount = await requireActiveChannelAccount(organizationId,channel);
            } catch (error: any) {
                return response
                    .status(422)
                    .json({
                        success: false,
                        message: error.message,
                    });
            } 

            const inbox =
                await prisma.inbox.findFirst({
                    where: {
                        organizationId,
                        channelAccountId: channelAccount.id,
                        status: 'ACTIVE',
                    },
                    orderBy: {
                        createdAt: 'asc',
                    },
                });

            let existingConversation =
                await prisma.conversation.findFirst({
                    where: {
                        organizationId,
                        contactId: contact.id,
                        channel,
                        status: {
                            in: [ConversationStatus.OPEN,ConversationStatus.PENDING],
                        },
                    },
                    include: {
                        contact: true,
                        channelAccount: true,
                        inbox: true,
                        messages: {
                            orderBy: {
                                createdAt: 'asc',
                            },
                        },
                    },

                    orderBy: {
                        createdAt: 'desc',
                    },
                });
 
            if (existingConversation && !existingConversation.channelAccountId) {
                existingConversation =
                    await prisma.conversation.update({
                        where: {
                            id: existingConversation.id,
                        },
                        data: {
                            channelAccountId: channelAccount.id,
                            ...(inbox && !existingConversation.inboxId ? {inboxId: inbox.id} : {}),
                        },
                        include: {
                            contact: true,
                            channelAccount: true,
                            inbox: true,
                            messages: {
                                orderBy: {
                                    createdAt: 'asc',
                                },
                            },
                        },
                    });
            } 

            if (existingConversation) {
                return response
                    .status(200)
                    .json({
                        success: true,
                        existing: true,
                        data: existingConversation,
                    });
            }
 
            const conversation =
                await prisma.$transaction(
                    async tx => {
                        const created =
                            await tx.conversation.create({
                                data: {
                                    organizationId,
                                    contactId: contact.id,
                                    channel,
                                    channelAccountId: channelAccount.id,
                                    inboxId: inbox?.id ?? null,
                                    subject: subject ?? null,
                                    status: ConversationStatus.OPEN,
                                    openedAt: new Date(),
                                },
                            });

                        await tx.conversationEvent.create({
                            data: {
                                organizationId,
                                conversationId: created.id,
                                type: ConversationEventType.CREATED,
                                metadata: {
                                    channel,
                                    channelAccountId: channelAccount.id,
                                },
                            },
                        });
                        return tx.conversation.findUnique({
                            where: {
                                id: created.id,
                            },
                            include: {
                                contact: true,
                                channelAccount: true,
                                inbox: true,
                                messages: true,
                            },
                        });
                    },
                );

            return response
                .status(201)
                .json({
                    success: true,
                    existing: false,
                    data: conversation,
                });
        } catch (error) {
            console.error('CREATE conversation error:',error,);
            return response
                .status(500)
                .json({
                    success: false,
                    message: 'Failed to create conversation',
                });
        }
    },
);

export default router;