import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';

export const ATTACHMENT_DIRECTORY = path.resolve(
    process.cwd(),
    'uploads',
    'attachments'
);

fs.mkdirSync(ATTACHMENT_DIRECTORY, { recursive: true,});
const MAX_ATTACHMENT_SIZE = 20 * 1024 * 1024;
const allowedMimeTypes = new Set([ 
    'image/jpeg',
    'image/png',
    'image/webp',
 
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
 
    'audio/ogg',
    'audio/webm',
    'audio/mp4',
    'audio/mpeg',
]);

function normalizeMimeType(mimeType: string): string {
    return String(mimeType || '')
        .split(';')[0]
        .trim()
        .toLowerCase();
}

export const attachmentUpload = multer({
    storage: multer.diskStorage({
        destination: (_req, _file, callback) => {
            callback(null, ATTACHMENT_DIRECTORY);
        },

        filename: (_req, file, callback) => {
            const extension = path.extname(file.originalname).toLowerCase();
            callback(null,`${crypto.randomUUID()}${extension}`);
        },
    }),

    limits: {
        fileSize: MAX_ATTACHMENT_SIZE,
        files: 1,
    },

    fileFilter: (_req, file, callback) => {
        const mimeType = normalizeMimeType(file.mimetype);

        if (!allowedMimeTypes.has(mimeType)) {
            callback(new Error(`Unsupported attachment type: ${file.mimetype}`));
            return;
        }

        callback(null, true);
    },
});