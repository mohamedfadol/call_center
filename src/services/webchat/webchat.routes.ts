import crypto from 'crypto';
import {Router,} from 'express';
import { z } from 'zod';
import {
  authMiddleware,
  type AuthRequest,
} from '../../../shared/auth';
import { prisma } from '../../../shared/prisma';
import {
  webChatAuthMiddleware,
  type WebChatRequest,
} from './webchat-auth.middleware';
import {
  createWebChatSession,
  getValidWebChatSession,
} from './webchat-session.service';
import {
  getWebChatMessages,
  receiveWebChatMessage,
} from './webchat.service';

import {sendAgentWebChatMessage,} from './webchat-agent.service';
const router = Router();


router.post('/session',
  async (request,response,) => {
    try {
      const schema = z.object({widgetKey: z.string().trim().min(10)});
      const parsed = schema.safeParse(request.body,);
      if (!parsed.success) {
        return response
          .status(422)
          .json({
            success: false,
            errors: parsed.error.flatten(),
          });
      }

      const result =
        await createWebChatSession({
          widgetKey: parsed.data.widgetKey,
          origin: request.headers.origin ?? request.headers.referer,
          userAgent: request.headers['user-agent'],
          ip: request.ip,
        });

      return response
        .status(201)
        .json({
          success: true,
          data: result,
        });
    } catch (error) {
      console.error('Create WebChat session error:', error,);
      return response
        .status(422)
        .json({
          success: false,
          message: error instanceof Error ? error.message : 'Unable to start chat',
        });
    }
  },
);

router.post('/conversations/:conversationId/messages',
  authMiddleware,
  async (request: AuthRequest,response,) => {
    try {
      if (!request.user) {
        return response
          .status(401)
          .json({
            success: false,
            message: 'Unauthorized',
          });
      }

      const schema = z.object({body: z.string().trim().min(1).max(4000),});
      const parsed = schema.safeParse(request.body,);
      if (!parsed.success) {
        return response
          .status(422)
          .json({
            success: false,
            errors: parsed.error.flatten(),
          });
      }

      const message =
        await sendAgentWebChatMessage(
          request.user.organizationId,
          request.user.id,
          String(request.params.conversationId,),
          parsed.data.body,
        );

      return response
        .status(201)
        .json({
          success: true,
          data: message,
        });
    } catch (error) {
      console.error('Send agent WebChat message error:',error,);

      return response
        .status(422)
        .json({
          success: false,
          message: error instanceof Error ? error.message : 'Unable to send WebChat message',
        });
    }
  },
);
 
router.get('/session',
  webChatAuthMiddleware,
  async (request: WebChatRequest,response,) => {
    try {
      const auth = request.webChatSession!;

      const session =
        await getValidWebChatSession(
          auth.sessionId,
          auth.organizationId,
        );

      return response.json({
        success:
          true,

        data: {
          id: session.id,
          visitorId: session.visitorId,
          conversationId: session.conversationId,
          expiresAt: session.expiresAt,
          widget: {
            id: session.widget.id,
            name: session.widget.name,
            title: session.widget.title,
            welcomeMessage: session.widget.welcomeMessage,
            primaryColor: session.widget.primaryColor,
            position: session.widget.position,
          },
        },
      });
    } catch (error) {
      return response
        .status(401)
        .json({
          success: false,
          message: error instanceof Error ? error.message : 'Invalid session',
        });
    }
  },
);


router.get('/messages',
  webChatAuthMiddleware,
  async (request: WebChatRequest,response,) => {
    try {
      const auth = request.webChatSession!;
      const messages = await getWebChatMessages(auth.sessionId,auth.organizationId);
      return response.json({
        success: true,
        data: messages,
      });
    } catch (error) {
      return response
        .status(422)
        .json({
          success: false,
          message: error instanceof Error ? error.message : 'Unable to load messages',
        });
    }
  },
);


router.post('/messages',webChatAuthMiddleware,
  async (request: WebChatRequest,response,) => {
    try {
      const schema = z.object({body: z.string().trim().min(1).max(4000),});
      const parsed = schema.safeParse(request.body,);
      if (!parsed.success) {
        return response
          .status(422)
          .json({
            success: false,
            errors: parsed.error.flatten(),
          });
      }

      const auth = request.webChatSession!;
      const result =
        await receiveWebChatMessage(
          auth.sessionId,
          auth.organizationId,
          parsed.data.body,
        );

      return response
        .status(201)
        .json({
          success: true,
          data: result,
        });
    } catch (error) {
      console.error('Send WebChat message error:',error,);

      return response
        .status(422)
        .json({
          success: false,
          message: error instanceof Error ? error.message : 'Unable to send message',
        });
    }
  },
);

router.get('/widgets',authMiddleware,
  async (request: AuthRequest,response,) => {
    if (!request.user) {
      return response
        .status(401)
        .json({
          success: false,
          message: 'Unauthorized',
        });
    }

    const widgets =
      await prisma
        .webChatWidget
        .findMany({
          where: {
            organizationId: request.user.organizationId,
          },

          include: {
            allowedDomains: true,
            channelAccount: {
              select: {
                id: true,
                name: true,
                status: true,
              },
            },
          },
          orderBy: {
            createdAt: 'desc',
          },
        });

    return response.json({
      success: true,
      data: widgets,
    });
  },
);
 
router.post('/widgets',authMiddleware,
  async (request: AuthRequest,response,) => {
    try {
      if (!request.user) {
        return response
          .status(401)
          .json({
            success: false,
            message: 'Unauthorized',
          });
      }

      const schema =
        z.object({
          name: z.string().trim().min(2),
          title: z.string().trim().min(1).optional(),
          welcomeMessage: z.string().trim().optional(),
          primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/,).optional(),
          position: z.enum(['LEFT','RIGHT',]).optional(),
          domains: z.array(z.string().trim().min(1),).default([]),
        });

      const parsed = schema.safeParse(request.body,);
      if (!parsed.success) {
        return response
          .status(422)
          .json({
            success: false,
            errors: parsed.error.flatten(),
          });
      }

      const organizationId = request.user.organizationId;
      const publicKey = `wgt_${crypto.randomBytes(24).toString('hex')}`;
      const result =
        await prisma
          .$transaction(
            async transaction => {
              const account =
                await transaction
                  .channelAccount
                  .create({
                    data: {
                      organizationId,
                      channel: 'WEBCHAT',
                      name: parsed.data.name,
                      externalAccountId: publicKey, 
                      accessToken: `webchat:${publicKey}`,
                      status: 'ACTIVE',
                      metadata: {
                        provider: 'WEBCHAT',
                      },
                    },
                  });

              const widget =
                await transaction
                  .webChatWidget
                  .create({
                    data: {
                      organizationId,
                      channelAccountId: account.id,
                      name: parsed.data.name,
                      publicKey,
                      title: parsed.data.title ?? 'Chat with us',
                      welcomeMessage: parsed.data.welcomeMessage,
                      primaryColor: parsed.data.primaryColor ?? '#2563eb',
                      position: parsed.data .position ?? 'RIGHT',
                      allowedDomains: {
                        create: parsed.data.domains.map(domain => ({ domain: domain.toLowerCase().replace(/^https?:\/\//,'',).replace(/^www\./,'',).replace(/\/.*$/,'',),}),),
                      },
                    },

                    include: {
                      allowedDomains: true,
                    },
                  });

              return widget;
            },
          );

      return response
        .status(201)
        .json({
          success: true,
          data: {
            ...result,
            installationCode: `<script src="${request.protocol}://${request.get('host')}/widget/bevatel-chat.js" data-widget-id="${result.publicKey}" async></script>`,
          },
        });
    } catch (error) {
      console.error('Create WebChat widget error:',error,);

      return response
        .status(500)
        .json({
          success: false,
          message: error instanceof Error ? error.message : 'Unable to create widget',
        });
    }
  },
);


export default router;