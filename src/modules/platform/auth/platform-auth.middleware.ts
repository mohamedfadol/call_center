import type {
    Request,
    Response,
    NextFunction,
} from 'express';

import jwt from 'jsonwebtoken';

import prisma from '../../../../shared/prisma';

import {
    getPlatformConfig,
} from '../platform.config';

export interface PlatformRequest extends Request {
    platformUser?: {
        id: string;
        name: string;
        email: string;
        role: string;
        sessionId: string;
        permissions: string[];
    };
}

export async function platformAuth(
    request: PlatformRequest,
    response: Response,
    next: NextFunction,
): Promise<void> {
    try {
        const authorization =
            request.headers.authorization ?? '';

        const match = /^Bearer ([^\s]+)$/i.exec(
            authorization,
        );

        if (!match) {
            response.status(401).json({
                success: false,
                code: 'PLATFORM_UNAUTHORIZED',
            });
            return;
        }

        const config = getPlatformConfig();

        let payload: string | jwt.JwtPayload;

        try {
            payload = jwt.verify(
                match[1],
                config.secret,
                {
                    algorithms: ['HS256'],
                    issuer: config.issuer,
                    audience: config.audience,
                },
            );
        } catch {
            response.status(401).json({
                success: false,
                code: 'INVALID_PLATFORM_TOKEN',
            });
            return;
        }

        if (
            typeof payload === 'string' ||
            payload.type !== 'platform' ||
            typeof payload.sub !== 'string' ||
            typeof payload.sid !== 'string'
        ) {
            response.status(401).json({
                success: false,
                code: 'INVALID_PLATFORM_TOKEN',
            });
            return;
        }

        const session = await prisma.platformSession.findFirst({
            where: {
                id: payload.sid,
                platformUserId: payload.sub,
                revokedAt: null,
                expiresAt: {
                    gt: new Date(),
                },
                platformUser: {
                    status: 'ACTIVE',
                },
            },
            include: {
                platformUser: true,
            },
        });

        if (!session) {
            response.status(401).json({
                success: false,
                code: 'PLATFORM_SESSION_INVALID',
            });
            return;
        }

        const user = session.platformUser;

        const permissions =
            await prisma.platformRolePermission.findMany({
                where: {
                    role: user.role,
                },
                select: {
                    permission: {
                        select: {
                            code: true,
                        },
                    },
                },
            });

        request.platformUser = {
            id: user.id,
            name: user.name,
            email: user.email,
            role: user.role,
            sessionId: session.id,
            permissions: permissions.map(
                item => item.permission.code,
            ),
        };

        next();

    } catch (error) {
        next(error);
    }
}

export function requirePlatformPermission(
    permission: string,
) {
    return (
        request: PlatformRequest,
        response: Response,
        next: NextFunction,
    ): void => {
        if (!request.platformUser) {
            response.status(401).json({
                success: false,
                code: 'PLATFORM_UNAUTHORIZED',
            });
            return;
        }

        if (
            !request.platformUser.permissions.includes(
                permission,
            )
        ) {
            response.status(403).json({
                success: false,
                code: 'PLATFORM_PERMISSION_DENIED',
            });
            return;
        }

        next();
    };
}