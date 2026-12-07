import type {
    NextFunction,
    Request,
    Response,
} from 'express';

import jwt, {
    type JwtPayload,
} from 'jsonwebtoken';

import prisma from '../../shared/prisma';

import {
    checkOrganizationAccess,
} from '../../shared/organization-access';

export interface AuthenticatedUser {
    id: string;
    organizationId: string;
    name: string;
    email: string;
    role: string;
}

export interface AuthenticatedRequest extends Request {
    user?: AuthenticatedUser;
}

interface AccessTokenPayload extends JwtPayload {
    id?: string;
    userId?: string;
    organizationId?: string;
    email?: string;
    role?: string;
}

export async function authMiddleware(
    request: AuthenticatedRequest,
    response: Response,
    next: NextFunction,
): Promise<void> {
    try {
        const authorizationHeader =
            request.headers.authorization;

        if (!authorizationHeader) {
            response.status(401).json({
                success: false,
                code: 'UNAUTHORIZED',
                message: 'Authorization header is required.',
            });
            return;
        }

        const [scheme, token] =
            authorizationHeader.split(' ');

        if (
            scheme?.toLowerCase() !== 'bearer' ||
            !token
        ) {
            response.status(401).json({
                success: false,
                code: 'INVALID_AUTHORIZATION',
                message: 'Invalid authorization header.',
            });
            return;
        }

        const jwtSecret = process.env.JWT_SECRET;

        if (!jwtSecret) {
            response.status(500).json({
                success: false,
                code: 'AUTH_CONFIGURATION_ERROR',
                message: 'Authentication configuration error.',
            });
            return;
        }

        let decoded: AccessTokenPayload;

        try {
            const payload = jwt.verify(
                token,
                jwtSecret,
                {
                    algorithms: ['HS256'],
                },
            );

            if (typeof payload === 'string') {
                throw new Error('Invalid token payload.');
            }

            decoded = payload as AccessTokenPayload;
        } catch (error) {
            response.status(401).json({
                success: false,
                code: error instanceof jwt.TokenExpiredError
                    ? 'TOKEN_EXPIRED'
                    : 'INVALID_TOKEN',
                message: 'Invalid or expired access token.',
            });
            return;
        }

        const userId = decoded.id ?? decoded.userId;

        if (
            typeof userId !== 'string' ||
            typeof decoded.organizationId !== 'string'
        ) {
            response.status(401).json({
                success: false,
                code: 'INVALID_TOKEN_PAYLOAD',
                message: 'Invalid access token payload.',
            });
            return;
        }

        const user = await prisma.user.findFirst({
            where: {
                id: userId,
                organizationId: decoded.organizationId,
            },
            select: {
                id: true,
                organizationId: true,
                name: true,
                email: true,
                role: true,
                status: true,
            },
        });

        if (!user) {
            response.status(401).json({
                success: false,
                code: 'USER_NOT_FOUND',
                message: 'User not found.',
            });
            return;
        }

        const organizationAccess =
            await checkOrganizationAccess(
                user.organizationId,
            );

        if (!organizationAccess.allowed) {
            response.status(403).json({
                success: false,
                code: organizationAccess.code,
                message: organizationAccess.message,
            });
            return;
        }

        if (user.status !== 'ACTIVE') {
            response.status(403).json({
                success: false,
                code: `ACCOUNT_${user.status}`,
                message: 'User account is not active.',
            });
            return;
        }

        request.user = {
            id: user.id,
            organizationId: user.organizationId,
            name: user.name,
            email: user.email,
            role: user.role,
        };

        next();

    } catch (error) {
        next(error);
    }
}

export function allowRoles(
    ...allowedRoles: string[]
) {
    return (
        request: AuthenticatedRequest,
        response: Response,
        next: NextFunction,
    ): void => {
        if (!request.user) {
            response.status(401).json({
                success: false,
                code: 'UNAUTHORIZED',
                message: 'Unauthorized.',
            });
            return;
        }

        if (!allowedRoles.includes(request.user.role)) {
            response.status(403).json({
                success: false,
                code: 'FORBIDDEN',
                message: 'Permission denied.',
            });
            return;
        }

        next();
    };
}