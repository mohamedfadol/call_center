import { validateContactTemplate } from './whatsapp-template-management.routes';
import { assertRecipientNotBlocked } from '../../modules/contacts/services/contact-blocking';
import 'dotenv/config';

import {
  Router,
  type NextFunction,
  type Response,
} from 'express';

import axios from 'axios';
import { z } from 'zod';

import { Prisma } from '../../../generated/prisma/client';
import { prisma } from '../../../shared/prisma';

import {
  authMiddleware,
  type AuthRequest,
} from '../../../shared/auth';


import { getWhatsAppMessagingWindow } from './whatsapp-messaging-window.service';


import { loadAuthorization, requirePermission } from '../../modules/rbac/permission.middleware';

const router = Router();

const WHATSAPP_WINDOW_MS = 24 * 60 * 60 * 1000;

const startConversationSchema = z
  .object({
    conversationId: z.string().uuid().optional(),
    channelAccountId: z
      .string()
      .trim()
      .min(1, 'Channel account ID is required'),

    phone: z
      .string()
      .trim()
      .min(8, 'Phone number is required'),

    displayName: z
      .string()
      .trim()
      .min(1)
      .optional(),

    mode: z.enum(['TEXT', 'TEMPLATE']),

    body: z
      .string()
      .trim()
      .optional(),

    templateId: z.string().regex(/^\d{1,30}$/).optional(),

    templateName: z
      .string()
      .trim()
      .optional(),

    templateLanguage: z
      .string()
      .trim()
      .default('en_US'),

    templateComponents: z
      .array(z.unknown())
      .optional(),
  })
  .superRefine((data, context) => {
    if (data.mode === 'TEXT' && !data.body) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['body'],
        message:
          'Message body is required when mode is TEXT',
      });
    }

    if (
      data.mode === 'TEMPLATE' &&
      !data.templateName
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['templateName'],
        message:
          'Template name is required when mode is TEMPLATE',
      });
    }
  });

type MessagingWindow = {
  isOpen: boolean;
  lastInboundAt: Date | null;
  expiresAt: Date | null;
};

type MetaSendResponse = {
  messaging_product?: string;
  contacts?: Array<{
    input?: string;
    wa_id?: string;
  }>;
  messages?: Array<{
    id?: string;
    message_status?: string;
  }>;
};

/**
 * Convert a value to a Prisma-compatible JSON value.
 */
function toPrismaJson(
  value: unknown,
): Prisma.InputJsonValue {
  return JSON.parse(
    JSON.stringify(value),
  ) as Prisma.InputJsonValue;
}

/**
 * Normalize an international phone number.
 */
function normalizePhone(phone: string): string {
  return phone
    .replace(/[^\d]/g, '')
    .replace(/^00/, '');
}

/**
 * Check whether the customer has sent a message
 * within the last 24 hours.
 *
 * Outbound messages do not extend this window.
 */
async function getMessagingWindow(
  organizationId: string,
  channelAccountId: string,
  contactId: string,
): Promise<MessagingWindow> {
  const lastInbound = await prisma.message.findFirst({
    where: {
      organizationId,
      contactId,
      direction: 'INBOUND',
      conversation: {
        channel: 'WHATSAPP',
        channelAccountId,
      },
    },
    orderBy: {
      createdAt: 'desc',
    },
    select: {
      createdAt: true,
    },
  });

  const lastInboundAt =
    lastInbound?.createdAt ?? null;

  const expiresAt = lastInboundAt
    ? new Date(
        lastInboundAt.getTime() +
          WHATSAPP_WINDOW_MS,
      )
    : null;

  return {
    isOpen:
      expiresAt !== null &&
      expiresAt.getTime() > Date.now(),

    lastInboundAt,
    expiresAt,
  };
}

/**
 * Send a WhatsApp message using Meta Graph API.
 */
async function sendWhatsAppMessage(input: {
  organizationId: string,
  phoneNumberId: string;
  accessToken: string;
  to: string;
  mode: 'TEXT' | 'TEMPLATE';
  body?: string;
  templateName?: string;
  templateLanguage: string;
  templateComponents?: unknown[];
}): Promise<MetaSendResponse> {
  await assertRecipientNotBlocked(input.organizationId,'WHATSAPP',input.to);
  const graphVersion =
    process.env.META_GRAPH_VERSION ?? 'v26.0';

  const url =
    `https://graph.facebook.com/${graphVersion}` +
    `/${encodeURIComponent(input.phoneNumberId)}/messages`;

  let payload: Record<string, unknown>;

  if (input.mode === 'TEMPLATE') {
    payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: input.to,
      type: 'template',
      template: {
        name: input.templateName,
        language: {
          code: input.templateLanguage,
        },
        ...(input.templateComponents
          ? {
              components: input.templateComponents,
            }
          : {}),
      },
    };
  } else {
    payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: input.to,
      type: 'text',
      text: {
        preview_url: false,
        body: input.body,
      },
    };
  }

  const result = await axios.post<MetaSendResponse>(
    url,
    payload,
    {
      headers: {
        Authorization: `Bearer ${input.accessToken}`,
        'Content-Type': 'application/json',
      },
      timeout: 20000,
    },
  );

  return result.data;
}

/**
 * POST /api/whatsapp/start-conversation
 *
 * Starts or continues a WhatsApp conversation.
 */
router.post(
  '/start-conversation',
  authMiddleware,
  loadAuthorization,
  requirePermission('conversations.reply'),
  async (
    request: AuthRequest,
    response: Response,
    next: NextFunction,
  ) => {
    try {
      // 1. Authentication.
      const user = request.user;

      if (!user) {
        return response.status(401).json({
          success: false,
          message: 'Authentication is required.',
          code: 'UNAUTHORIZED',
        });
      }

      // 2. Validation.
      const parsed =
        startConversationSchema.safeParse(
          request.body,
        );

      if (!parsed.success) {
        return response.status(422).json({
          success: false,
          message:
            'The submitted WhatsApp conversation data is invalid.',
          code: 'VALIDATION_ERROR',
          errors: parsed.error.flatten(),
        });
      }

      const input = parsed.data;

      const organizationId =
        user.organizationId;

      const normalizedPhone =
        normalizePhone(input.phone);

      if (
        normalizedPhone.length < 8 ||
        normalizedPhone.length > 15
      ) {
        return response.status(422).json({
          success: false,
          message:
            'A valid international phone number is required.',
          code: 'INVALID_PHONE',
        });
      }

      // 3. Resolve WhatsApp account.
      const channelAccount =
        await prisma.channelAccount.findFirst({
          where: {
            id: input.channelAccountId,
            organizationId,
            channel: 'WHATSAPP',
            status: 'ACTIVE',
          },
        });

      if (!channelAccount) {
        return response.status(404).json({
          success: false,
          message:
            'The selected WhatsApp Business account was not found or is inactive.',
          code: 'WHATSAPP_ACCOUNT_NOT_FOUND',
        });
      }

      if (!channelAccount.phoneNumberId) {
        return response.status(422).json({
          success: false,
          message:
            'The selected WhatsApp account does not have a phoneNumberId.',
          code: 'PHONE_NUMBER_ID_MISSING',
        });
      }

      if (!channelAccount.accessToken) {
        return response.status(422).json({
          success: false,
          message:
            'The selected WhatsApp account does not have an access token.',
          code: 'ACCESS_TOKEN_MISSING',
        });
      }

      if (input.mode === 'TEMPLATE' && input.templateId) {
        try {
          await validateContactTemplate(channelAccount, input.templateId, input.templateName!, input.templateLanguage, input.templateComponents ?? []);
        } catch (error) {
          const e = error as {status?: number; message?: string};
          const status = [404,422,429,502,503].includes(e.status ?? 0) ? e.status! : 502;
          if (status === 429) response.set('Retry-After','60');
          return response.status(status).json({success:false,message:status===502?'Unable to verify approved template. Refresh and retry.':e.message});
        }
      }

      // 4. Resolve existing WhatsApp identity.
      const existingIdentity =
        await prisma.contactIdentity.findUnique({
          where: {
            organizationId_channel_externalId: {
              organizationId,
              channel: 'WHATSAPP',
              externalId: normalizedPhone,
            },
          },
          include: {
            contact: true,
          },
        });
 
      let contact = existingIdentity?.contact ?? null;

      if (!contact) {
        contact = await prisma.contact.findFirst({
          where: {
            organizationId,
            phone: normalizedPhone,
          },
        });
      }

      if (contact?.status === "BLOCKED") return response.status(403).json({success:false,message:"Contact is blocked"});
      const selected = input.conversationId ? await prisma.conversation.findFirst({
        where: { id: input.conversationId, organizationId, channel: 'WHATSAPP', channelAccountId: channelAccount.id },
      }) : null;
      if (input.conversationId && (!selected || !contact || selected.contactId !== contact.id)) {
        return response.status(422).json({ success: false, message: 'Selected conversation does not match the WhatsApp recipient.' });
      }
      // 5. Check customer-service window.
      const messagingWindow = contact
        ? await getWhatsAppMessagingWindow({
            organizationId,
            channelAccountId: channelAccount.id,
            contactId: contact.id,
          })
        : {
            isOpen: false,
            canSendText: false,
            canSendTemplate: true,
            lastInboundAt: null,
            expiresAt: null,
            remainingSeconds: 0,
          };


      if (input.mode === 'TEXT' && !messagingWindow.isOpen) {
        return response.status(422).json({
          success: false,
          message: 'The 24-hour WhatsApp customer service window is closed. Send an approved template message.',
          code: 'WHATSAPP_WINDOW_EXPIRED',
          data: {
            canSendText: false,
            canSendTemplate: true,
            lastInboundAt:
              messagingWindow.lastInboundAt,
            windowExpiresAt:
              messagingWindow.expiresAt,
          },
        });
      }

      // 6. Create contact if necessary.
      if (!contact) {
        contact = await prisma.contact.create({
          data: {
            organizationId,
            displayName:
              input.displayName ??
              normalizedPhone,
            phone: normalizedPhone,
            status: 'ACTIVE',
          },
        });
      }

      // 7. Ensure WhatsApp identity exists.
      if (!existingIdentity) {
        await prisma.contactIdentity.upsert({
          where: {
            organizationId_channel_externalId: {
              organizationId,
              channel: 'WHATSAPP',
              externalId: normalizedPhone,
            },
          },
          create: {
            organizationId,
            contactId: contact.id,
            channel: 'WHATSAPP',
            externalId: normalizedPhone,
            phone: normalizedPhone,
          },
          update: {},
        });
      }

      // 8. Find the latest active conversation.
      let conversation = selected ??
        await prisma.conversation.findFirst({
          where: {
            organizationId,
            contactId: contact.id,
            channelAccountId:
              channelAccount.id,
            channel: 'WHATSAPP',
            status: {
              in: [
                'OPEN',
                'PENDING',
                'SNOOZED',
              ],
            },
          },
          orderBy: {
            createdAt: 'desc',
          },
        });

      // 9. Create or reopen a conversation.
      if (!conversation) {
        const previousConversation =
          await prisma.conversation.findFirst({
            where: {
              organizationId,
              contactId: contact.id,
              channelAccountId:
                channelAccount.id,
              channel: 'WHATSAPP',
            },
            orderBy: {
              createdAt: 'desc',
            },
          });

        if (previousConversation) {
          conversation =
            await prisma.conversation.update({
              where: {
                id: previousConversation.id,
              },
              data: {
                status: 'OPEN',
                openedAt: new Date(),
                closedAt: null,
                resolvedAt: null,
                snoozedUntil: null,
                statusChangedAt: new Date(),
                statusChangedById: user.id,
              },
            });

          await prisma.conversationEvent.create({
            data: {
              organizationId,
              conversationId:
                conversation.id,
              actorUserId: user.id,
              type: 'REOPENED',
              fromStatus:
                previousConversation.status,
              toStatus: 'OPEN',
              reason:
                'WhatsApp conversation reopened for outbound messaging.',
              metadata: {
                provider: 'META',
                channel: 'WHATSAPP',
              },
            },
          });
        } else {
          const inbox =
            await prisma.inbox.findFirst({
              where: {
                organizationId,
                channelAccountId:
                  channelAccount.id,
                status: 'ACTIVE',
              },
              orderBy: {
                createdAt: 'asc',
              },
            });

          conversation =
            await prisma.conversation.create({
              data: {
                organizationId,
                contactId: contact.id,
                channelAccountId:
                  channelAccount.id,
                inboxId: inbox?.id ?? null,
                channel: 'WHATSAPP',
                status: 'OPEN',
                priority: 'NORMAL',
                openedAt: new Date(),
              },
            });

          await prisma.conversationEvent.create({
            data: {
              organizationId,
              conversationId:
                conversation.id,
              actorUserId: user.id,
              type: 'CREATED',
              metadata: {
                provider: 'META',
                channel: 'WHATSAPP',
              },
            },
          });
        }
      }

      // 10. Send message to Meta.
      let metaResponseData: MetaSendResponse;

      try {
        metaResponseData =
          await sendWhatsAppMessage({
            organizationId,
            phoneNumberId:
              channelAccount.phoneNumberId,
            accessToken:
              channelAccount.accessToken,
            to: normalizedPhone,
            mode: input.mode,
            body: input.body,
            templateName:
              input.templateName,
            templateLanguage:
              input.templateLanguage,
            templateComponents:
              input.templateComponents,
          });
      } catch (error) {
        if (axios.isAxiosError(error)) {
          const metaError =
            error.response?.data as
              | {
                  error?: {
                    message?: string;
                    code?: number;
                  };
                }
              | undefined;

          console.error(
            '[WhatsApp] Meta send failed:',
            metaError ?? error.message,
          );

          const providerStatus =
            error.response?.status;

          const httpStatus =
            providerStatus &&
            providerStatus >= 400 &&
            providerStatus < 500
              ? providerStatus
              : 502;

          return response
            .status(httpStatus)
            .json({
              success: false,
              message:
                metaError?.error?.message ??
                'Meta rejected the WhatsApp message.',
              code: 'META_SEND_FAILED',
              providerCode:
                metaError?.error?.code ??
                null,
            });
        }

        throw error;
      }

      // 11. Resolve Meta message ID.
      const externalMessageId =
        metaResponseData.messages?.[0]?.id;

      if (!externalMessageId) {
        console.error(
          '[WhatsApp] Meta response missing message ID:',
          metaResponseData,
        );

        return response.status(502).json({
          success: false,
          message:
            'Meta returned no message ID.',
          code: 'META_MESSAGE_ID_MISSING',
        });
      }

      // 12. Persist outbound message.
      const message =
        await prisma.message.create({
          data: {
            organizationId,
            conversationId:
              conversation.id,
            contactId: contact.id,
            senderUserId: user.id,

            direction: 'OUTBOUND',

            type:
              input.mode === 'TEXT'
                ? 'TEXT'
                : 'TEMPLATE',

            body:
              input.mode === 'TEXT'
                ? input.body
                : input.templateName,

            externalMessageId,
            status: 'SENT',

            metadata: toPrismaJson({
              provider: 'META',
              channel: 'WHATSAPP',
              mode: input.mode,

              templateName:
                input.mode === 'TEMPLATE'
                  ? input.templateName ??
                    null
                  : null,

              templateLanguage:
                input.mode === 'TEMPLATE'
                  ? input.templateLanguage
                  : null,

              templateComponents:
                input.mode === 'TEMPLATE'
                  ? input.templateComponents ??
                    null
                  : null,

              providerResponse:
                metaResponseData,
            }),
          },
        });

      // 13. Update last message timestamp.
      conversation =
        await prisma.conversation.update({
          where: {
            id: conversation.id,
          },
          data: {
            lastMessageAt:
              message.createdAt,
          },
        });

      // 14. Record conversation activity.
      await prisma.conversationEvent.create({
        data: {
          organizationId,
          conversationId:
            conversation.id,
          actorUserId: user.id,
          type: 'MESSAGE_SENT',
          metadata: {
            provider: 'META',
            channel: 'WHATSAPP',
            externalMessageId,
          },
        },
      });

      // 15. Return the original API structure.
      return response.status(201).json({
        success: true,

        message:
          input.mode === 'TEMPLATE'
            ? 'WhatsApp template message accepted by Meta.'
            : 'WhatsApp text message accepted by Meta.',

        data: {
          contact: {
            id: contact.id,
            displayName:
              contact.displayName,
            phone: contact.phone,
          },

          conversation: {
            id: conversation.id,
            channel:
              conversation.channel,
            status:
              conversation.status,
            channelAccountId:
              conversation.channelAccountId,
            lastMessageAt:
              conversation.lastMessageAt,
          },

          message: {
            id: message.id,
            direction:
              message.direction,
            type: message.type,
            body: message.body,
            status: message.status,
            externalMessageId:
              message.externalMessageId,
            createdAt:
              message.createdAt,
          },

          provider: {
            messageId:
              externalMessageId,
          },

          messagingWindow: {
            isOpen:
              messagingWindow.isOpen,
            lastInboundAt:
              messagingWindow.lastInboundAt,
            expiresAt:
              messagingWindow.expiresAt,
          },
        },
      });
    } catch (error) {
      console.error(
        '[WhatsApp] Start conversation error:',
        error,
      );

      return next(error);
    }
  },
);

export default router;
