import { Router } from 'express';

import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';

import prisma from '../../../../shared/prisma';

import {
    getPlatformConfig,
} from '../platform.config';

import {
    platformAuth,
    type PlatformRequest,
} from './platform-auth.middleware';

import {
    platformRateLimit,
} from '../middleware/platform-rate-limit.middleware';

const router = Router();

const loginSchema = z.object({
    email: z.string().trim().email().max(191),
    password: z.string().min(1).max(72),
}).strict();

const dummyHash = bcrypt.hashSync(
    'platform-invalid-account',
    12,
);

router.post(
    '/login',
    platformRateLimit('login', 5, 60),
    async (request, response, next) => {
        try {
            const validation =
                loginSchema.safeParse(request.body);

            if (!validation.success) {
                return response.status(422).json({
                    success: false,
                    code: 'VALIDATION_ERROR',
                    errors: validation.error.flatten(),
                });
            }

            const config = getPlatformConfig();

            const email =
                validation.data.email.toLowerCase();

            const user = await prisma.platformUser.findUnique({
                where: { email },
            });

            const passwordValid = await bcrypt.compare(
                validation.data.password,
                user?.passwordHash ?? dummyHash,
            );

            if (
                !user ||
                !passwordValid ||
                user.status !== 'ACTIVE'
            ) {
                return response.status(401).json({
                    success: false,
                    code: 'INVALID_CREDENTIALS',
                    message: 'Invalid email or password.',
                });
            }

            const expiresAt = new Date(
                Date.now() + config.ttlMinutes * 60_000,
            );

            const session = await prisma.$transaction(
                async tx => {
                    const created =
                        await tx.platformSession.create({
                            data: {
                                platformUserId: user.id,
                                expiresAt,
                                ipAddress: request.ip?.slice(0, 64),
                                userAgent: request
                                    .get('user-agent')
                                    ?.slice(0, 500),
                            },
                        });

                    await tx.platformUser.update({
                        where: { id: user.id },
                        data: {
                            lastLoginAt: new Date(),
                        },
                    });

                    await tx.platformAuditLog.create({
                        data: {
                            platformUserId: user.id,
                            action: 'PLATFORM_LOGIN',
                            entityType: 'PlatformSession',
                            entityId: created.id,
                        },
                    });

                    return created;
                },
            );

            const token = jwt.sign(
                {
                    type: 'platform',
                    sid: session.id,
                },
                config.secret,
                {
                    algorithm: 'HS256',
                    subject: user.id,
                    issuer: config.issuer,
                    audience: config.audience,
                    expiresIn: config.ttlMinutes * 60,
                },
            );

            return response.json({
                success: true,
                data: {
                    accessToken: token,
                    tokenType: 'Bearer',
                    expiresAt,
                    user: {
                        id: user.id,
                        name: user.name,
                        email: user.email,
                        role: user.role,
                    },
                },
            });

        } catch (error) {
            next(error);
        }
    },
);

router.get(
    '/me',
    platformAuth,
    (request: PlatformRequest, response) => {
        response.json({
            success: true,
            data: request.platformUser,
        });
    },
);

router.get(
    '/sessions',
    platformAuth,
    async (request: PlatformRequest, response, next) => {
        try {
            const sessions =
                await prisma.platformSession.findMany({
                    where: {
                        platformUserId: request.platformUser!.id,
                        revokedAt: null,
                        expiresAt: {
                            gt: new Date(),
                        },
                    },
                    orderBy: {
                        createdAt: 'desc',
                    },
                    take: 100,
                });

            response.json({
                success: true,
                data: sessions.map(session => ({
                    ...session,
                    current:
                        session.id ===
                        request.platformUser!.sessionId,
                })),
            });

        } catch (error) {
            next(error);
        }
    },
);

router.post(
    '/logout',
    platformAuth,
    async (request: PlatformRequest, response, next) => {
        try {
            const user = request.platformUser!;

            await prisma.$transaction([
                prisma.platformSession.updateMany({
                    where: {
                        id: user.sessionId,
                        platformUserId: user.id,
                        revokedAt: null,
                    },
                    data: {
                        revokedAt: new Date(),
                    },
                }),

                prisma.platformAuditLog.create({
                    data: {
                        platformUserId: user.id,
                        action: 'PLATFORM_LOGOUT',
                        entityType: 'PlatformSession',
                        entityId: user.sessionId,
                    },
                }),
            ]);

            response.json({
                success: true,
                message: 'Logged out successfully.',
            });

        } catch (error) {
            next(error);
        }
    },
);

router.delete(
    '/sessions/:id',
    platformAuth,
    async (request: PlatformRequest, response, next) => {
        try {
            const parsed = z.uuid().safeParse(
                request.params.id,
            );

            if (!parsed.success) {
                return response.status(422).json({
                    success: false,
                    code: 'INVALID_SESSION_ID',
                });
            }

            const user = request.platformUser!;

            const revoked = await prisma.$transaction(
                async tx => {
                    const result =
                        await tx.platformSession.updateMany({
                            where: {
                                id: parsed.data,
                                platformUserId: user.id,
                                revokedAt: null,
                            },
                            data: {
                                revokedAt: new Date(),
                            },
                        });

                    if (result.count) {
                        await tx.platformAuditLog.create({
                            data: {
                                platformUserId: user.id,
                                action: 'PLATFORM_SESSION_REVOKED',
                                entityType: 'PlatformSession',
                                entityId: parsed.data,
                            },
                        });
                    }

                    return result.count;
                },
            );

            if (!revoked) {
                return response.status(404).json({
                    success: false,
                    code: 'SESSION_NOT_FOUND',
                });
            }

            response.json({
                success: true,
            });

        } catch (error) {
            next(error);
        }
    },
);

export default router;