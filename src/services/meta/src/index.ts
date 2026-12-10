import { assertContactNotBlocked } from '../../../modules/contacts/services/contact-blocking';
import { validateWhatsAppAccountIds } from '../whatsapp-account-validation';
import 'dotenv/config';

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan'; 
import { Queue } from 'bullmq';
import { z } from 'zod';

import { prisma } from '../../../../shared/prisma';
import { getMetaProvider } from '../../../services/meta/providers/provider.factory';
import {MessengerMessagingWindowError,} from '../../../services/meta/providers/messenger.provider';
import {
  AuthRequest,
  authMiddleware,
} from '../../../../shared/auth';
 

const app = express();
app.use(cors());
app.use(helmet());
app.use(express.json());
app.use(morgan('dev'));

const connection = {
  host: process.env.REDIS_HOST ?? '127.0.0.1',
  port: Number(process.env.REDIS_PORT ??6379,),
};

const metaQueue = new Queue('meta-webhooks',{connection,},);
app.get('/health', (_request, response) => {
  response.json({
    success: true,
    service: 'meta',
  });
});

app.post('/meta/accounts',
  authMiddleware,
  async (request: AuthRequest, response) => {
    const schema = z.object({
      channel: z.enum([
        'WHATSAPP',
        'FACEBOOK',
        'INSTAGRAM',
      ]),

      name: z.string(),
      externalAccountId: z.string().trim().optional(),
      phoneNumberId: z.string().trim().optional(),
      pageId: z.string().optional(),
      instagramAccountId: z.string().optional(),
      accessToken: z.string(),
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return response.status(422).json({
        success: false,
        errors: parsed.error.flatten(),
      });
    }

    const whatsappError = validateWhatsAppAccountIds(parsed.data);
    if (whatsappError) {
      return response.status(422).json({ success: false, message: whatsappError });
    }

    const account =
      await prisma.channelAccount.create({
        data: {
          organizationId: request.user!.organizationId,
          ...parsed.data,
        },
      });

    response.status(201).json({
      success: true,
      data: {
        ...account,
        accessToken: undefined,
      },
    });
  },
);

app.get(
  '/meta/accounts',
  authMiddleware,
  async (request: AuthRequest, response) => {
    const accounts =
      await prisma.channelAccount.findMany({
        where: {
          organizationId:
            request.user!.organizationId,
        },

        select: {
          id: true,
          channel: true,
          name: true,
          externalAccountId: true,
          phoneNumberId: true,
          pageId: true,
          instagramAccountId: true,
          status: true,
          createdAt: true,
        },
      });

    response.json({
      success: true,
      data: accounts,
    });
  },
);

 
app.get('/webhooks/meta',
  (request, response) => {
    const mode = request.query['hub.mode'];
    const verifyToken = request.query['hub.verify_token'];
    const challenge = request.query['hub.challenge'];
    if (mode === 'subscribe' && verifyToken === process.env.META_VERIFY_TOKEN ) {
      return response
        .status(200)
        .send(challenge);
    }
    return response.sendStatus(403);
  },
);
  

app.post('/webhooks/meta',
  async (request, response) => {
    const receipt = 
      await prisma.webhookReceipt.create({
        data: {
          source: 'META',
          payload: request.body,
        },
      });

    await metaQueue.add(
      'meta-event',
      {
        receiptId: receipt.id,
        payload: request.body,
      },

      {
        removeOnComplete: 1000,
        removeOnFail: 5000,
      },
    );

    response.sendStatus(200);
  },
);

app.post(
    '/meta/conversations/:conversationId/messages',
    authMiddleware,
    async (request: AuthRequest, response) => {
        try {
            if (!request.user) {
                return response.status(401).json({
                    success: false,
                    message: 'Unauthorized',
                });
            }

            const schema = z.object({text: z.string().trim().min(1),});
            const parsed = schema.safeParse(request.body);
            if (!parsed.success) {
                return response.status(422).json({
                    success: false,
                    errors: parsed.error.flatten(),
                });
            }

            const organizationId = request.user.organizationId;
            const userId = request.user.id;
            const conversationId = String(request.params.conversationId);
            const conversation =
                await prisma.conversation.findFirst({
                    where: {
                        id: conversationId,
                        organizationId,
                    },
                    include: {
                        contact: {
                            include: {
                                identities: true,
                            },
                        },
                        channelAccount: true,
                    },
                });

            if (!conversation) {
                return response.status(404).json({
                    success: false,
                    message: 'Conversation not found',
                });
            }

            const channel = conversation.channel;
            if (channel !== 'WHATSAPP' && channel !== 'FACEBOOK' && channel !== 'INSTAGRAM') {
                return response.status(422).json({
                    success: false,
                    message: `Unsupported channel: ${channel}`,
                });
            }

            const account = conversation.channelAccount;
            if (!account) {
                return response.status(422).json({
                    success: false,
                    message: 'Conversation has no channel account',
                });
            }

            if (account.organizationId !== organizationId || account.channel !== channel) {
                return response.status(422).json({
                    success: false,
                    message: 'Invalid conversation channel account',
                });
            }

            const identity = conversation.contact.identities.find(identity => identity.channel === channel && identity.organizationId === organizationId);
            if (!identity) {
                return response.status(422).json({
                    success: false,
                    message: `Contact has no ${channel} identity`,
                });
            }

            await assertContactNotBlocked(organizationId,conversation.contactId);
            const provider = getMetaProvider(channel);
            const result = await provider.sendText({
                account: {
                    id: account.id,
                    organizationId: account.organizationId,
                    channel,
                    name: account.name,
                    externalAccountId: account.externalAccountId,
                    phoneNumberId: account.phoneNumberId,
                    pageId: account.pageId,
                    instagramAccountId: account.instagramAccountId,
                    accessToken: account.accessToken,
                },
                recipientId: identity.externalId,
                body: parsed.data.text,
            });

            const message = await prisma.message.create({
                data: {
                    organizationId,
                    conversationId: conversation.id,
                    contactId: conversation.contactId,
                    senderUserId: userId,
                    direction: 'OUTBOUND',
                    type: 'TEXT',
                    body: parsed.data.text,
                    externalMessageId: result.externalMessageId,
                    status: 'SENT',
                    metadata: JSON.parse(
                        JSON.stringify(result.raw ?? {})
                    ),
                },
            });

            await prisma.conversation.update({
                where: {
                    id: conversation.id,
                },
                data: {
                    lastMessageAt: message.createdAt,
                },
            });

            await prisma.conversationEvent.create({
                data: {
                    organizationId,
                    conversationId: conversation.id,
                    actorUserId: userId,
                    type: 'MESSAGE_SENT',
                },
            });

            return response.status(201).json({
                success: true,
                message: 'Message sent successfully',
                data: message,
            });

        } catch (error) {
            console.error('[Meta] Message sending failed:', error);

            if (error instanceof MessengerMessagingWindowError) {
                return response.status(422).json({
                    success: false,
                    code: error.code,
                    message: error.message,
                });
            }

            return response.status(500).json({
                success: false,
                message: 'Failed to send message',
            });
        }
    }
);
 
const port = Number(process.env.META_PORT) || 4004;
app.listen(port, () => {
  console.log(`Meta service running on http://localhost:${port}`,);
});