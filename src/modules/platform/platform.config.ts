import 'dotenv/config';

export function getPlatformConfig() {
    const secret = process.env.PLATFORM_JWT_SECRET?.trim();
    const host = process.env.PLATFORM_HOST?.trim().toLowerCase();

    const ttlMinutes = Number(
        process.env.PLATFORM_SESSION_TTL_MINUTES ?? 480,
    );

    if (
        !secret ||
        secret.length < 64 ||
        secret === process.env.JWT_SECRET
    ) {
        throw new Error('Invalid PLATFORM_JWT_SECRET.');
    }

    if (!host) {
        throw new Error('PLATFORM_HOST is required.');
    }

    if (
        !Number.isInteger(ttlMinutes) ||
        ttlMinutes < 5 ||
        ttlMinutes > 1440
    ) {
        throw new Error('Invalid platform session TTL.');
    }

    return {
        secret,
        host,
        ttlMinutes,
        issuer: 'bevatel-platform',
        audience: 'bevatel-owner',
    };
}