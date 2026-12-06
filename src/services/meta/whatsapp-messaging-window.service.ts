import { prisma } from '../../../shared/prisma';

const WINDOW_MS = 24 * 60 * 60 * 1000;
const SAFETY_MARGIN_MS = 60 * 1000;

export type WhatsAppMessagingWindow = {
  isOpen: boolean;
  canSendText: boolean;
  canSendTemplate: boolean;
  lastInboundAt: Date | null;
  expiresAt: Date | null;
  remainingSeconds: number;
};

export async function getWhatsAppMessagingWindow(input: {
  organizationId: string;
  channelAccountId: string;
  contactId: string;
}): Promise<WhatsAppMessagingWindow> {
  const now = Date.now();
  // Use Meta's original timestamp, not the time the webhook was persisted.
  const candidates = await prisma.message.findMany({
    where: {
      organizationId: input.organizationId,
      contactId: input.contactId,
      direction: 'INBOUND',
      conversation: {
        channel: 'WHATSAPP',
        channelAccountId: input.channelAccountId,
      },
    },
    select: { metadata: true },
  });
  let latest = 0;
  for (const message of candidates) {
    const metadata = message.metadata;
    if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) continue;
    const raw = metadata.raw;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const timestamp = raw.timestamp;
    if (typeof timestamp !== 'string' && typeof timestamp !== 'number') continue;
    if (!/^\d+$/.test(String(timestamp))) continue;
    const ms = Number(timestamp) * 1000;
    if (Number.isSafeInteger(ms) && ms > latest && ms <= now) latest = ms;
  }
  const lastInboundAt = latest ? new Date(latest) : null;
  const expiresAt = latest ? new Date(latest + WINDOW_MS) : null;
  const remainingMs = expiresAt ? Math.max(0, expiresAt.getTime() - Date.now()) : 0;
  const isOpen = remainingMs > SAFETY_MARGIN_MS;
  return { isOpen, canSendText: isOpen, canSendTemplate: true,
    lastInboundAt, expiresAt, remainingSeconds: Math.floor(remainingMs / 1000) };
}
