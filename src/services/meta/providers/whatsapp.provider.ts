import { assertRecipientNotBlocked } from '../../../modules/contacts/services/contact-blocking';
import 'dotenv/config';
import fs from 'node:fs/promises';

import type {
  MetaProvider,
  SendMessageResult,
  SendTextInput,
  SendMediaInput,

} from './provider.types';


type WhatsAppResponse = {
  messaging_product?: string;

  contacts?: Array<{
    input?: string;
    wa_id?: string;
  }>;

  messages?: Array<{
    id?: string;
    message_status?: string;
  }>;

  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    fbtrace_id?: string;
  };
};


function validateWhatsAppMedia(
    mediaType: SendMediaInput['mediaType'],
    mimeType: string,
): string {
    const normalized = mimeType
        .split(';')[0]
        .trim()
        .toLowerCase();

    if (mediaType !== 'AUDIO') {
        return normalized;
    }

    const supportedAudioMimeTypes = new Set([
        'audio/ogg',
        'audio/mpeg',
        'audio/mp4',
        'audio/aac',
        'audio/amr',
    ]);

    if (!supportedAudioMimeTypes.has(normalized)) {
        throw new Error(`WhatsApp does not support this audio format: ${mimeType}. ` +'Convert the recording to a supported audio format before sending.');
    }

    return normalized;
}

class WhatsAppProvider implements MetaProvider
{
  async sendText(input: SendTextInput, ): Promise<SendMessageResult> {
    await assertRecipientNotBlocked(input.account.organizationId,input.account.channel,input.recipientId);
    const graphVersion = process.env.META_GRAPH_VERSION ?? 'v26.0';
    const phoneNumberId = input.account.phoneNumberId;
    if (!phoneNumberId) {
      throw new Error('WhatsApp phoneNumberId is missing',);
    }

    const url = `https://graph.facebook.com/${graphVersion}/${phoneNumberId}/messages`;

    const payload: Record<string, unknown> = { 
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: input.recipientId,
      type: 'text',
      text: {
        preview_url: false,
        body: input.body,
      },
    };

    if (input.replyToExternalMessageId) {
      payload.context = {
        message_id: input.replyToExternalMessageId,
      };
    }

    const response =
      await fetch(url,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${input.account.accessToken}`,
            'Content-Type': 'application/json',
          },

          body: JSON.stringify(payload,),
        },
      );

    const result = await response.json() as WhatsAppResponse;
    if (!response.ok) {
      console.error('WhatsApp API error:',result,);
      throw new Error(result.error?.message ??'WhatsApp API request failed',);
    }

    const externalMessageId = result.messages?.[0]?.id;
    if (!externalMessageId) {
      throw new Error('WhatsApp did not return a message id',);
    }
    return {
      externalMessageId,
      raw: result,
    };
  }

  async sendMedia(input: SendMediaInput): Promise<SendMessageResult> {
    await assertRecipientNotBlocked(input.account.organizationId,input.account.channel,input.recipientId);

    const mimeType = validateWhatsAppMedia(
        input.mediaType,
        input.mimeType,
    );

    const graphVersion = process.env.META_GRAPH_VERSION ?? 'v26.0';
    const phoneNumberId = input.account.phoneNumberId;
    const accessToken = input.account.accessToken;
    if (!phoneNumberId || !accessToken) {
        throw new Error('WhatsApp channel account is not configured');
    }

    const supportedTypes = {
        IMAGE: 'image',
        DOCUMENT: 'document',
        VIDEO: 'video',
        AUDIO: 'audio',
    } as const;

    const messageType = supportedTypes[input.mediaType];
    if (!messageType) {
        throw new Error('Unsupported WhatsApp media type');
    }
    const fileBuffer = await fs.readFile(input.filePath);
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append(
        'file',
        new Blob([new Uint8Array(fileBuffer)], {
          type: mimeType,
        }),
        input.fileName
    );
    const mediaUploadResponse = await fetch(
        `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(phoneNumberId)}/media`,
        {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${accessToken}`,
            },
            body: form,
            signal: AbortSignal.timeout(30000),
        }
    );
    const mediaUploadResult = await mediaUploadResponse.json() as {
        id?: string;
        error?: { message?: string };
    };
    if (!mediaUploadResponse.ok || !mediaUploadResult.id) {
        throw new Error(mediaUploadResult.error?.message ?? 'WhatsApp media upload failed');
    }
    const mediaId = mediaUploadResult.id;
    const mediaPayload: Record<string, unknown> = {id: mediaId};
    if (messageType === 'audio' && mimeType === 'audio/ogg') {
        mediaPayload.voice = true;
    }

    if (messageType === 'document') {
        mediaPayload.filename = input.fileName;
    }
    if (input.caption && ['image', 'video', 'document'].includes(messageType)) {
        mediaPayload.caption = input.caption;
    }
    const messagePayload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: input.recipientId,
        type: messageType,
        [messageType]: mediaPayload,
    };

    const sendResponse = await fetch(
        `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(phoneNumberId)}/messages`,
        {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(messagePayload),
            signal: AbortSignal.timeout(30000),
        }
    );

    const sendResult = await sendResponse.json() as {
        messages?: Array<{ id?: string }>;
        error?: { message?: string };
    };

    if (!sendResponse.ok || !sendResult.messages?.[0]?.id) {
        throw new Error(sendResult.error?.message ?? 'WhatsApp attachment sending failed');
    }

    return {
        externalMessageId: sendResult.messages[0].id!,
        raw: {
            ...sendResult,
            mediaId,
        },
    };
}

}

export const whatsappProvider = new WhatsAppProvider();