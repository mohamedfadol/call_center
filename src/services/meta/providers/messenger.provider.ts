import { assertRecipientNotBlocked } from '../../../modules/contacts/services/contact-blocking';
import 'dotenv/config';

import type {
  MetaProvider,
  SendMessageResult,
  SendTextInput,
  SendMediaInput,
} from './provider.types';
import fs from 'node:fs/promises';

type MessengerResponse = {
  recipient_id?: string;
  message_id?: string;
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    fbtrace_id?: string;
  };
};


export class MessengerMessagingWindowError extends Error {
  readonly code = 'MESSAGING_WINDOW_EXPIRED';
  constructor(message: string) {
    super(message);
    this.name = 'MessengerMessagingWindowError';
  }
}

class MessengerProvider implements MetaProvider
{
    async sendText(input: SendTextInput): Promise<SendMessageResult> {
    await assertRecipientNotBlocked(input.account.organizationId,input.account.channel,input.recipientId);
      const graphVersion = process.env.META_GRAPH_VERSION ?? 'v26.0';
      const pageId = input.account.pageId;
      if (!pageId) {
        throw new Error('Facebook pageId is missing');
      }

      if (!input.account.accessToken) {
        throw new Error('Facebook Page access token is missing',);
      }

      if (!input.recipientId) {
        throw new Error('Messenger recipient PSID is missing',);
      }

      const url = `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(pageId)}/messages`;
      const response =
        await fetch(
          url,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${input.account.accessToken}`,
              'Content-Type': 'application/json',
            },

            body: JSON.stringify({
                recipient: {id: input.recipientId,},
                messaging_type: 'RESPONSE',
                message: {text: input.body,},
              }),
            signal: AbortSignal.timeout(15000,),
          },
        );

      const result = await response.json() as MessengerResponse;
      if (!response.ok) {
        const metaError = result.error;
        console.error('Messenger API error:', {
          status: response.status,
          code: metaError?.code,
          subcode: metaError?.error_subcode,
          type: metaError?.type,
          message: metaError?.message,
          traceId: metaError?.fbtrace_id,
        });

        const isMessagingWindowError = metaError?.code === 10 && /outside the allowed window/i.test(metaError.message ?? '');
        if (isMessagingWindowError) {
          throw new MessengerMessagingWindowError('The Facebook Messenger messaging window has expired.');
        }
        throw new Error(metaError?.message ?? 'Messenger API request failed');
      }

      if (!result.message_id) {
        throw new Error('Messenger did not return message_id',);
      }

      return {
        externalMessageId: result.message_id,
        raw: result,
      };
    }

    async sendMedia(input: SendMediaInput,): Promise<SendMessageResult> 
    {
    await assertRecipientNotBlocked(input.account.organizationId,input.account.channel,input.recipientId);
      const graphVersion = process.env.META_GRAPH_VERSION ?? 'v26.0';
      const pageId = input.account.pageId?.trim();
      const accessToken = input.account.accessToken?.trim();
      const recipientId = input.recipientId?.trim();

      if (!pageId || !accessToken || !recipientId) {
          throw new Error('Facebook Messenger account or recipient is missing');
      }

      const mediaTypeMap = {
          IMAGE: 'image',
          AUDIO: 'audio',
          VIDEO: 'video',
          DOCUMENT: 'file',
      } as const;

      const attachmentType = mediaTypeMap[input.mediaType];
      if (!attachmentType) {
          throw new Error('Unsupported Messenger attachment type');
      }

      const mimeType = input.mimeType.split(';')[0].trim().toLowerCase();
      const fileBuffer = await fs.readFile(input.filePath);
      const form = new FormData();
      form.append('recipient', JSON.stringify({ id: recipientId }));
      form.append('messaging_type','RESPONSE');
      form.append('message',
          JSON.stringify({
              attachment: {
                  type: attachmentType,
                  payload: {
                      is_reusable: false,
                  },
              },
          })
      );

      form.append('filedata', new Blob([new Uint8Array(fileBuffer)],{ type: mimeType }), input.fileName);
      const url = `https://graph.facebook.com/${graphVersion}/` +`${encodeURIComponent(pageId)}/messages`;
      const response = await fetch(url, {
          method: 'POST',
          headers: {
              Authorization: `Bearer ${accessToken}`,
          },
          body: form,
          signal: AbortSignal.timeout(30000),
      });

      const result = await response.json() as MessengerResponse;
      if (!response.ok) {
          console.error('Messenger attachment error:', {
              status: response.status,
              error: result.error,
          });

          const metaError = result.error;
          if (metaError?.code === 10 && /outside the allowed window/i.test(metaError.message ?? '')) {
              throw new MessengerMessagingWindowError('The Facebook Messenger messaging window has expired.');
          }
          throw new Error(metaError?.message ?? 'Messenger attachment sending failed');
      }

      if (!result.message_id) {
          throw new Error('Messenger did not return an attachment message ID');
      }

      return {
          externalMessageId: result.message_id,
          raw: result,
      };
  }
}

export const messengerProvider = new MessengerProvider();