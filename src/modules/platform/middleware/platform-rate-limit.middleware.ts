import type {
    Request,
    Response,
    NextFunction,
} from 'express';

import { createHash } from 'node:crypto';

import { redis } from '../../../../shared/redis';

const RATE_LIMIT_SCRIPT = `
    local count = redis.call('INCR', KEYS[1])

    if count == 1 then
        redis.call('EXPIRE', KEYS[1], ARGV[1])
    end

    return count
`;

export function platformRateLimit(
    scope: string,
    limit: number,
    windowSeconds: number,
) {
    return async (
        request: Request,
        response: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const ip =
                request.ip ??
                request.socket.remoteAddress ??
                'unknown';

            const identity = createHash('sha256')
                .update(ip)
                .digest('hex');

            const key =
                `bevatel:platform:rate:${scope}:${identity}`;

            const count = Number(
                await redis.eval(
                    RATE_LIMIT_SCRIPT,
                    1,
                    key,
                    windowSeconds,
                ),
            );

            if (count > limit) {
                const ttl = await redis.ttl(key);

                response.setHeader(
                    'Retry-After',
                    String(Math.max(1, ttl)),
                );

                response.status(429).json({
                    success: false,
                    code: 'RATE_LIMIT_EXCEEDED',
                    message: 'Too many requests.',
                });

                return;
            }

            next();

        } catch {
            response.status(503).json({
                success: false,
                code: 'RATE_LIMIT_UNAVAILABLE',
            });
        }
    };
}