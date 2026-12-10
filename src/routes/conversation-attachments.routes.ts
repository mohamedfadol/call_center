import { assertContactNotBlocked } from '../modules/contacts/services/contact-blocking';

import { Router, Request, Response, NextFunction } from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import crypto from 'node:crypto';
import { attachmentUpload } from '../middleware/upload.middleware';
import type { AuthRequest } from '../../shared/auth';
import { prisma } from '../../shared/prisma';

import { ensureConversationChannelAccount } from '../services/conversations/channel-account.service';
import { getWhatsAppMessagingWindow } from '../services/meta/whatsapp-messaging-window.service';
import { getMetaProvider } from '../services/meta/providers/provider.factory';

import {
    emitToConversation,
    emitToOrganization,
} from '../realtime/socket';

const router = Router();
type SupportedMediaType = 'IMAGE' | 'DOCUMENT' | 'AUDIO';

const supportedMimeTypes: Record<string, SupportedMediaType> = {
    'image/jpeg': 'IMAGE',
    'image/png': 'IMAGE',
    'application/pdf': 'DOCUMENT',
 
    'audio/ogg': 'AUDIO',
    'audio/webm': 'AUDIO',
    'audio/mp4': 'AUDIO',
 
    'audio/mpeg': 'AUDIO',
    'audio/aac': 'AUDIO',
    'audio/amr': 'AUDIO',
};

function normalizeMimeType(value: string): string {
    return value.split(';')[0].trim().toLowerCase();
}

async function deleteUploadedFile(filePath?: string): Promise<void> {
    if (!filePath) return;
    await fs.unlink(filePath).catch(() => undefined);
}

async function saveOutboundMedia(file: Express.Multer.File): Promise<string> {
    const directory = path.resolve(
        process.cwd(),
        'storage',
        'outbound-media'
    );

    await fs.mkdir(directory, { recursive: true });
    const extension = path.extname(file.originalname).toLowerCase();
    const filename = `${crypto.randomUUID()}${extension}`;
    const destination = path.join(directory, filename);
    await fs.copyFile(file.path, destination);
    return filename;
}

async function validateFileSignature(file: Express.Multer.File): Promise<boolean> 
{
    const handle = await fs.open(file.path, 'r');
    try {
        const buffer = Buffer.alloc(64);
        const { bytesRead } = await handle.read(
            buffer, 0,
            buffer.length, 0
        );

        const mimeType = normalizeMimeType(file.mimetype);
        if (mimeType === 'image/jpeg') {
            return bytesRead >= 3 &&
                buffer[0] === 0xff &&
                buffer[1] === 0xd8 &&
                buffer[2] === 0xff;
        }

        if (mimeType === 'image/png') {
            return bytesRead >= 8 &&
                buffer.subarray(0, 8).equals(
                    Buffer.from([
                        0x89, 0x50, 0x4e, 0x47,
                        0x0d, 0x0a, 0x1a, 0x0a
                    ])
                );
        }

        if (mimeType === 'application/pdf') {
            return bytesRead >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-';
        }

        if (mimeType === 'audio/ogg') {
            return bytesRead >= 4 && buffer.subarray(0, 4).toString('ascii') === 'OggS';
        }

        if (mimeType === 'audio/webm') {
            return bytesRead >= 4 && buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
        }

        if (mimeType === 'audio/mp4') {
            return bytesRead >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp';
        }

        if (mimeType === 'audio/mpeg') {
            return bytesRead >= 3 && (buffer.subarray(0, 3).toString('ascii') === 'ID3' || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0));
        } 

        if (mimeType === 'audio/amr') {
            return bytesRead >= 6 && buffer.subarray(0, 6).toString('ascii') === '#!AMR\n';
        }

        if (mimeType === 'audio/aac') {
            return bytesRead >= 2 && buffer[0] === 0xff && (buffer[1] & 0xf6) === 0xf0;
        }

        return false;

    } finally {
        await handle.close();
    }
}

function emitMessageCreated(organizationId: string,conversationId: string,message: unknown): void 
{
    emitToOrganization(organizationId,'message.created',message);
    emitToConversation(conversationId,'message.created',message);
}

function emitMessageStatusUpdated(organizationId: string,conversationId: string,message: unknown): void 
{
    emitToOrganization(organizationId,'message.status.updated',message);
    emitToConversation(conversationId,'message.status.updated',message);
}

router.post('/conversations/:conversationId/attachments',
    (req: Request,res: Response,next: NextFunction) => {
        attachmentUpload.single('file')(req,res,error => {
                if (!error) {
                    next();
                    return;
                }

                if (error instanceof multer.MulterError) {
                    res.status(400).json({
                        success: false,
                        message: error.code === 'LIMIT_FILE_SIZE' ? 'Maximum attachment size is 20 MB' : error.message,
                    });

                    return;
                }

                res.status(400).json({
                    success: false,
                    message: error instanceof Error ? error.message : 'Invalid attachment',
                });
            }
        );
    },

    async (req: AuthRequest, res: Response) => {
        const file = req.file;

        try {
            const conversationId = String(req.params.conversationId ?? '').trim();
            const caption = typeof req.body?.caption === 'string' ? req.body.caption.trim() : '';
            if (!file) {
                return res.status(400).json({
                    success: false,
                    message: 'Attachment is required',
                });
            }

            if (!conversationId) {
                return res.status(400).json({
                    success: false,
                    message: 'Conversation ID is required',
                });
            }

            const user = req.user;
            if (!user?.id || !user.organizationId) {
                return res.status(401).json({
                    success: false,
                    message: 'Unauthorized',
                });
            }

            const organizationId = user.organizationId; 
            const mimeType = normalizeMimeType(file.mimetype);
            const mediaType = supportedMimeTypes[mimeType];
            if (!mediaType) {
                return res.status(422).json({
                    success: false,
                    message: `Unsupported attachment type: ${mimeType}`,
                });
            }

            const validSignature = await validateFileSignature(file);
            if (!validSignature) {
                return res.status(422).json({
                    success: false,
                    message: 'Invalid attachment content or MIME type mismatch',
                });
            }
 
            const existingConversation =
                await prisma.conversation.findFirst({
                    where: {
                        id: conversationId,
                        organizationId,
                    },
                    select: {
                        id: true,
                        channel: true,
                    },
                });

            if (!existingConversation) {
                return res.status(404).json({
                    success: false,
                    message: 'Conversation not found',
                });
            }

            const channel = existingConversation.channel;
            if (channel !== 'WHATSAPP' && channel !== 'FACEBOOK') {
                return res.status(422).json({
                    success: false,
                    message: `Attachment sending for ${channel} is not implemented yet`,
                });
            }
 
            const conversation = await ensureConversationChannelAccount(conversationId);
            if (conversation.organizationId !== organizationId) {
                return res.status(403).json({
                    success: false,
                    message: 'Forbidden',
                });
            }

            const channelAccount = conversation.channelAccount;
            if (!channelAccount) {
                return res.status(422).json({
                    success: false,
                    message: 'Conversation has no channel account',
                });
            } 

            if (
                channelAccount.organizationId !== organizationId ||
                channelAccount.channel !== channel ||
                channelAccount.status !== 'ACTIVE'
            ) {
                return res.status(422).json({
                    success: false,
                    message: `${channel} channel account is invalid or disabled`,
                });
            }
 
            const identity = conversation.contact.identities.find(item => item.channel === channel);
            if (!identity?.externalId) {
                return res.status(422).json({
                    success: false,
                    message: `Contact has no ${channel} identity`,
                });
            }
 
            if (channel === 'WHATSAPP') {
                const window = await getWhatsAppMessagingWindow({
                    organizationId,
                    channelAccountId: channelAccount.id,
                    contactId: conversation.contactId,
                });
                if (!window.canSendText) {
                    return res.status(422).json({
                        success: false,
                        code: 'WHATSAPP_WINDOW_EXPIRED',
                        message: 'The WhatsApp customer service window is closed. Send an approved template.',
                        data: { ...window, canSendMedia: false, windowExpiresAt: window.expiresAt },
                    });
                }
            }

            await assertContactNotBlocked(organizationId,conversation.contactId);
            const provider = getMetaProvider(channel);
            if (!provider.sendMedia) {
                return res.status(501).json({
                    success: false,
                    message: `${channel} media provider is not configured`,
                });
            }

            const safeFileName = path.basename(file.originalname).replace(/[\r\n"]/g, '_');
            const storedMediaFile = channel === 'FACEBOOK' ? await saveOutboundMedia(file) : null;
            const queuedMessage = await prisma.message.create({
                data: {
                    organizationId,
                    conversationId: conversation.id,
                    contactId: conversation.contactId,
                    senderUserId: user.id,
                    direction: 'OUTBOUND',
                    type: mediaType,
                    purpose: 'NORMAL',
                    body: caption || null,
                    mimeType,
                    status: 'QUEUED',
                    metadata: {
                        provider: 'META',
                        channel,
                        fileName: safeFileName,
                        fileSize: file.size,
                        ...(storedMediaFile ? {storageFile: storedMediaFile, storageProvider: 'LOCAL'} : {}),
                    },
                },
            });

            emitMessageCreated(organizationId, conversation.id, queuedMessage);
            let result: {
                externalMessageId: string;
                raw: unknown;
            };

            try {
                result = await provider.sendMedia({
                    account: {
                        id: channelAccount.id,
                        organizationId: channelAccount.organizationId,
                        channel: channel,
                        name: channelAccount.name,
                        externalAccountId: channelAccount.externalAccountId,
                        phoneNumberId: channelAccount.phoneNumberId,
                        pageId: channelAccount.pageId,
                        instagramAccountId: channelAccount.instagramAccountId,
                        accessToken: channelAccount.accessToken,
                    },
                    recipientId: identity.externalId,
                    filePath: file.path,
                    fileName: safeFileName,
                    mimeType,
                    mediaType,
                    caption: caption || undefined,
                });
            } catch (providerError) {
                const errorMessage = providerError instanceof Error ? providerError.message : String(providerError);
                const failedMessage = await prisma.message.update({
                    where: {
                        id: queuedMessage.id,
                    },
                    data: {
                        status: 'FAILED',
                        metadata: {
                            provider: 'META',
                            channel: channel,
                            fileName: safeFileName,
                            fileSize: file.size,
                            error: errorMessage,
                        },
                    },
                });

                emitMessageStatusUpdated(organizationId, conversation.id, failedMessage);

                return res.status(502).json({
                    success: false,
                    message: errorMessage,
                    data: {
                        messageId: failedMessage.id,
                        status: failedMessage.status,
                    },
                });
            }

            const raw = result.raw as {
                mediaId?: string;
                attachment_id?: string;
                message_id?: string;
            };
            const mediaId = raw.mediaId ?? raw.attachment_id;
            let sentMessage;
            try {
                sentMessage = await prisma.$transaction(
                    async transaction => {
                        const updated =
                            await transaction.message.update({
                                where: {
                                    id: queuedMessage.id,
                                },
                                data: {
                                    status: 'SENT',
                                    externalMessageId: result.externalMessageId,
                                    metadata: {
                                        provider: 'META',
                                        channel,
                                        ...(mediaId ? { mediaId } : {}),
                                        fileName: safeFileName,
                                        fileSize: file.size,
                                    },
                                },
                            });

                        await transaction.conversation.update({
                            where: {
                                id: conversation.id,
                            },
                            data: {
                                lastMessageAt: updated.createdAt,
                            },
                        });

                        await transaction.conversationEvent.create({
                            data: {
                                organizationId,
                                conversationId: conversation.id,
                                actorUserId: user.id,
                                type: 'MESSAGE_SENT',
                            },
                        });
                        return updated;
                    }
                );
            } catch (databaseError) {
                console.error(`${channel} attachment accepted but database update failed:`,
                    {
                        messageId: queuedMessage.id,
                        externalMessageId: result.externalMessageId,
                        error: databaseError,
                    }
                );

                return res.status(500).json({
                    success: false,
                    message: `${channel} accepted the attachment, but saving its status failed. Do not resend before checking the message.`,
                    data: {
                        messageId: queuedMessage.id,
                        externalMessageId: result.externalMessageId,
                    },
                });
            }

            emitMessageStatusUpdated(organizationId, conversation.id, sentMessage);
            return res.status(201).json({
                success: true,
                message: `${channel} attachment accepted successfully`,
                data: sentMessage,
            });

        } catch (error) {
            console.error('Conversation attachment upload error:',error);
            return res.status(500).json({
                success: false,
                message:error instanceof Error ? error.message : 'Unable to process attachment',
            });
        } finally {
             
            await deleteUploadedFile(file?.path);
        }
    }
);

export default router;
