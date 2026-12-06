import crypto from 'node:crypto';

import type {
    Request,
    Response,
    NextFunction,
} from 'express';

type MetaWebhookRequest = Request & {
    rawBody?: Buffer;
};

export function verifyMetaSignature(
    request: MetaWebhookRequest,
    response: Response,
    next: NextFunction,
): void {
    const secret = process.env.META_APP_SECRET;
    if (!secret) {
        response.status(503).json({
            success: false,
            message: 'Webhook verification is not configured',
        });
        return;
    }

    const rawBody = request.rawBody;
    const signature = request.header('x-hub-signature-256');
    if (!rawBody || !signature) {
        response.status(403).json({
            success: false,
            message: 'Missing webhook signature',
        });
        return;
    }

    const expected = 'sha256=' +
        crypto
            .createHmac('sha256', secret)
            .update(rawBody)
            .digest('hex');

    const actualBuffer = Buffer.from(signature, 'utf8');
    const expectedBuffer = Buffer.from(expected, 'utf8');

    if (actualBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(actualBuffer, expectedBuffer)) {
        response.status(403).json({
            success: false,
            message: 'Invalid webhook signature',
        });
        return;
    }

    next();
}