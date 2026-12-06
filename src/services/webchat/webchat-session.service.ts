import crypto from 'crypto';

import jwt from 'jsonwebtoken';
import { prisma } from '../../../shared/prisma';
import type {CreateWebChatSessionInput,WebChatSessionPayload,} from './webchat.types';
const SESSION_DAYS = 30;

function normalizeOrigin(
  value?: string,
): string | null {
  if (!value) {
    return null;
  }

  try {
    const url = new URL(value);
    return url.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return value
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .split('/')[0];
  }
}


function hashIp(ip?: string,): string | null {
  if (!ip) {
    return null;
  }
  const salt = process.env.WEBCHAT_IP_SALT ?? process.env.JWT_SECRET ?? 'webchat';
  return crypto.createHash('sha256').update(`${salt}:${ip}`).digest('hex');
}


function generateVisitorId(): string {
  return crypto.randomBytes(24).toString('hex');
}


function signSessionToken(
  payload: WebChatSessionPayload,
): string {
  const secret = process.env.WEBCHAT_JWT_SECRET ?? process.env.JWT_SECRET;

  if (!secret) {
    throw new Error('WEBCHAT_JWT_SECRET or JWT_SECRET is not configured',);
  }

  return jwt.sign(payload,secret,{
      expiresIn: '30d',
    },
  );
}


async function validateDomain(
  widgetId: string,
  origin?: string,
) {
  const allowedDomains = await prisma
      .webChatAllowedDomain
      .findMany({
        where: {
          widgetId,
        },

        select: {
          domain: true,
        },
      });
 
  if (allowedDomains.length === 0) {
    return;
  }

  const currentDomain = normalizeOrigin(origin);
  if (!currentDomain) {
    throw new Error('Website origin is required',);
  }

  const allowed =
    allowedDomains.some(
      item => {
        const domain = normalizeOrigin(item.domain,);
        return (domain === currentDomain);
      },
    );

  if (!allowed) {
    throw new Error(`Domain ${currentDomain} is not allowed to use this chat widget`,);
  }
}


export async function createWebChatSession(input: CreateWebChatSessionInput) 
{
  const widget =
    await prisma
      .webChatWidget
      .findFirst({
        where: {
          publicKey: input.widgetKey,
          status: 'ACTIVE',
          channelAccount: {
            status: 'ACTIVE',
            channel: 'WEBCHAT',
          },
        },

        include: {
          channelAccount:  true,
        },
      });

  if (!widget) {
    throw new Error('WebChat widget not found or disabled',);
  }

  await validateDomain(widget.id, input.origin);
  const visitorId = generateVisitorId();
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + SESSION_DAYS);

  const session =
    await prisma
      .webChatSession
      .create({
        data: {
          organizationId: widget.organizationId,
          widgetId: widget.id,
          visitorId,
          userAgent: input.userAgent,
          ipHash: hashIp(input.ip),
          expiresAt,
        },
      });

  const token =
    signSessionToken({
      sessionId: session.id,
      visitorId: session.visitorId,
      organizationId: session.organizationId,
      widgetId: widget.id,
      type: 'WEBCHAT_VISITOR',
    });

  return {
    token,
    session: {
      id: session.id,
      visitorId: session.visitorId,
      expiresAt: session.expiresAt,
    },

    widget: {
      id: widget.id,
      name: widget.name,
      title: widget.title,
      welcomeMessage: widget.welcomeMessage,
      primaryColor: widget.primaryColor,
      position: widget.position,
    },
  };
}

export async function getValidWebChatSession(
  sessionId: string,
  organizationId: string,
) {
  const session =
    await prisma
      .webChatSession
      .findFirst({
        where: {
          id: sessionId,
          organizationId,
          expiresAt: {
            gt: new Date(),
          },
        },

        include: {
          widget: {
            include: {
              channelAccount: true,
            },
          },
        },
      });

  if (!session) {
    throw new Error('WebChat session expired or not found',);
  }

  await prisma
    .webChatSession
    .update({
      where: {
        id: session.id,
      },
      data: {
        lastSeenAt: new Date(),
      },
    });

  return session;
}