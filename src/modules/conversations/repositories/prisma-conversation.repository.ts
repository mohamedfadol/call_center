import {
    Prisma,
    type ConversationPriority,
    type ConversationStatus, 
    ConversationEventType,  
} from '../../../../generated/prisma/client';

import prisma from '../../../../shared/prisma';

import type {ConversationRepository} from './conversation.repository';
import type {ConversationListQuery} from '../types/conversation.types';
import type {UpdateConversationStatusInput,} from '../types/conversation.types';

const conversationListInclude = {
    contact: true,
    channelAccount: {
        select: {
            id: true,
            channel: true,
            name: true,
            externalAccountId: true,
            phoneNumberId: true,
            pageId: true,
            instagramAccountId: true,
        },
    },
    assignedUser: {
        select: {
            id: true,
            name: true,
            email: true,
        },
    },
    messages: {
        orderBy: {
            createdAt: 'desc' as const,
        },
        take: 1,
    },
    labels: {
        include: { label: true},
    },
} satisfies Prisma.ConversationInclude;


const conversationDetailsInclude = {
    contact: true,
    channelAccount: {
        select: {
            id: true,
            channel: true,
            name: true,
            externalAccountId: true,
            phoneNumberId: true,
            pageId: true,
            instagramAccountId: true,
        },
    },
    assignedUser: {
        select: {
            id: true,
            name: true,
            email: true,
        },
    },
    messages: {
        orderBy: {
            createdAt: 'asc' as const,
        },
    },
    labels: {
        include: {
            label: true,
        },
    },

    events: {
        orderBy: {
            createdAt: 'asc' as const,
        },
    },

    activities: {
        orderBy: {
            createdAt: 'asc' as const,
        },
    },
    
} satisfies Prisma.ConversationInclude;


export class PrismaConversationRepository implements ConversationRepository {

    async findMany(query: ConversationListQuery): Promise<{conversations: unknown[]; total: number;}> {
        const where = this.buildWhere(query);
        const skip = (query.page - 1) * query.limit;
        const orderBy: Prisma.ConversationOrderByWithRelationInput = query.sort === 'oldest' ? { lastMessageAt: 'asc'} : { lastMessageAt: 'desc'};
        const [conversations,total] =
            await prisma.$transaction([
                prisma.conversation.findMany({
                    where,
                    include: conversationListInclude,
                    orderBy,
                    skip,
                    take: query.limit,
                }),
                prisma.conversation.count({where}),
            ]);
        return {conversations,total};
    }


    async findById(organizationId: string,conversationId: string,): Promise<unknown | null> 
    {
        return prisma.conversation.findFirst({
            where: {id: conversationId, organizationId,},
            include: conversationDetailsInclude,
        });
    }

    async updateStatus(input: UpdateConversationStatusInput): Promise<unknown | null> {

        const {
            organizationId,
            conversationId,
            actorUserId,
            status,
            snoozedUntil,
            reason,
        } = input;

        return prisma.$transaction(async (tx) => {
            const existing = await tx.conversation.findFirst({
                where: {
                    id: conversationId,
                    organizationId,
                },
                select: {
                    id: true,
                    status: true,
                },
            });

            if (!existing) {
                return null;
            } 
            if (existing.status === status) {
                return tx.conversation.findFirst({
                    where: {
                        id: conversationId,
                        organizationId,
                    },
                    include: conversationDetailsInclude,
                });
            }

            const now = new Date();
            const until = snoozedUntil ? new Date(snoozedUntil) : null;
            if (status === 'SNOOZED' && (!until || !Number.isFinite(until.getTime()) || until <= now)) {
                throw Object.assign(
                    new Error('A future snooze time is required.'),
                    { statusCode: 422 },
                );
            }

            const data: Prisma.ConversationUpdateManyMutationInput = {
                status,
                resolvedAt: status === 'RESOLVED' ? now : null,
                closedAt: status === 'CLOSED' ? now : null,
                snoozedUntil: status === 'SNOOZED' ? until : null,
                statusChangedAt: now,
                statusChangedById: actorUserId,
            };
 
            const updated = await tx.conversation.updateMany({
                where: {
                    id: conversationId,
                    organizationId,
                    status: existing.status,
                },
                data,
            });

            if (updated.count !== 1) {
                throw Object.assign(
                    new Error(
                        'Conversation status changed. Please retry.',
                    ),
                    { statusCode: 409 },
                );
            }

            const eventType: ConversationEventType =
                status === 'OPEN' &&
                ['RESOLVED', 'CLOSED'].includes(existing.status)
                    ? ConversationEventType.REOPENED
                    : status === 'RESOLVED'
                        ? ConversationEventType.RESOLVED
                        : status === 'CLOSED'
                            ? ConversationEventType.CLOSED
                            : ConversationEventType.STATUS_CHANGED;

            await tx.conversationEvent.create({
                data: {
                    organizationId,
                    conversationId,
                    actorUserId,
                    type: eventType,
                    fromStatus: existing.status,
                    toStatus: status,
                    reason: reason ?? null,
                },
            });

            const actor = await tx.user.findFirst({
                where: {
                    id: actorUserId,
                    organizationId,
                },
                select: {
                    name: true,
                },
            });

            await tx.conversationActivity.create({
                data: {
                    conversationId,
                    type: eventType,
                    actorId: actorUserId,
                    actorName: actor?.name ?? 'System',
                    reason: reason ?? null,
                    metadata: {
                        fromStatus: existing.status,
                        toStatus: status,
                        previousStatus: existing.status,
                        newStatus: status,
                        snoozedUntil:
                            status === 'SNOOZED'
                                ? until?.toISOString() ?? null
                                : null,
                    },
                },
            });

            return tx.conversation.findFirst({
                where: {
                    id: conversationId,
                    organizationId,
                },
                include: conversationDetailsInclude,
            });
        });
    }

    async updateAssignment(
        organizationId: string,
        conversationId: string,
        assignedUserId: string | null,
    ): Promise<unknown> {

        await prisma.conversation.updateMany({
            where: {id: conversationId,organizationId,},
            data: { assignedUserId},
        });

        return this.findById(organizationId,conversationId,);
    }

    async updatePriority(
        organizationId: string,
        conversationId: string,
        priority: ConversationPriority,
    ): Promise<unknown> {

        await prisma.conversation.updateMany({
            where: {
                id: conversationId,
                organizationId,
            },
            data: {
                priority,
            },
        });
        return this.findById(organizationId,conversationId,);
    }


    async exists(
        organizationId: string,
        conversationId: string,
    ): Promise<boolean> {

        const conversation =
            await prisma.conversation.findFirst({
                where: {id: conversationId, organizationId,},
                select: {id: true,},
            });
        return Boolean(conversation,);
    }


    private buildWhere( query: ConversationListQuery,): Prisma.ConversationWhereInput 
    {
        const where: Prisma.ConversationWhereInput = {organizationId: query.organizationId,};
        if (query.status) {
            where.status = query.status;
        }
        if (query.channel) {
            where.channel = query.channel;
        }
        if (query.channelAccountId) {
            where.channelAccountId = query.channelAccountId;
        }
        if (query.unassigned === true) {
            where.assignedUserId = null;

        } else if (query.assignedUserId) {
            where.assignedUserId = query.assignedUserId;
        }
        if (query.search) {
            where.OR = [
                {subject: {contains: query.search,},},
                {contact: {is: {displayName: {contains: query.search,},},},},
                {contact: {is: {phone: {contains:query.search,},},},},
                {contact: {is: {email: {contains: query.search,},},},},
                {messages: {some: {body: {contains:query.search,},},},},
            ];
        }
        return where;
    }
}