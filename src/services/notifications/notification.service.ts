import { pushNotification } from '../../modules/push-notifications/push.service';
import { NotificationType } from '../../../generated/prisma/enums';
import type { Prisma } from '../../../generated/prisma/client';
import { emitToUser } from '../../realtime/socket';
import { prisma } from '../../../shared/prisma';

type CreateNotificationInput = {
  organizationId: string;
  userId: string;
  conversationId?: string | null;
  type: NotificationType;
  title: string;
  body: string;
};

export class NotificationService {
  async create(input: CreateNotificationInput) {
    const notification = await prisma.notification.create({
      data: {
        organizationId: input.organizationId,
        userId: input.userId,
        conversationId: input.conversationId ?? null,
        type: input.type,
        title: input.title,
        body: input.body,
      },
    });

    emitToUser(notification.userId,'notification.created',notification);
    console.log('[Notifications] Real-time event emitted:', {
      notificationId: notification.id,
      userId: notification.userId,
      organizationId: notification.organizationId,
    });
    void pushNotification(notification);
    return notification;
  }

  async list(
    organizationId: string,
    userId: string,
    options: {
      page?: number;
      limit?: number;
      unreadOnly?: boolean;
    } = {},
  ) {
    const page = Math.max(1, options.page ?? 1);
    const limit = Math.min(100, Math.max(1, options.limit ?? 20));
    const where: Prisma.NotificationWhereInput = {
      organizationId,
      userId,
      ...(options.unreadOnly ? { isRead: false } : {}),
    };

    const [notifications, total, unreadCount] =
      await prisma.$transaction([
        prisma.notification.findMany({
          where,
          orderBy: [
            { createdAt: 'desc' },
            { id: 'desc' },
          ],
          skip: (page - 1) * limit,
          take: limit,
          select: {
            id: true,
            type: true,
            title: true,
            body: true,
            conversationId: true,
            isRead: true,
            readAt: true,
            createdAt: true,
          },
        }),
        prisma.notification.count({ where }),
        prisma.notification.count({
          where: {
            organizationId,
            userId,
            isRead: false,
          },
        }),
      ]);

    return {
      notifications,
      unreadCount,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async unreadCount(
    organizationId: string,
    userId: string,
  ) {
    const count = await prisma.notification.count({
      where: {
        organizationId,
        userId,
        isRead: false,
      },
    });

    return { unreadCount: count };
  }

  async markRead(organizationId: string,userId: string,notificationId: string) {
    const result = await prisma.notification.updateMany({
      where: {
        id: notificationId,
        organizationId,
        userId,
        isRead: false,
      },
      data: {
        isRead: true,
        readAt: new Date(),
      },
    });

    return {
      updated: result.count,
    };
  }

  async markAllRead(organizationId: string,userId: string) {
    const result = await prisma.notification.updateMany({
      where: {
        organizationId,
        userId,
        isRead: false,
      },
      data: {
        isRead: true,
        readAt: new Date(),
      },
    });

    return {
      updated: result.count,
    };
  }
}

export const notificationService = new NotificationService();
