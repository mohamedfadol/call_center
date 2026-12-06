import type {
    NextFunction,
    Request,
    Response,
} from 'express';

import jwt, {type JwtPayload} from 'jsonwebtoken';
import prisma from '../../shared/prisma';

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

        const authorizationHeader = request.headers.authorization;
        if (!authorizationHeader) {
            response.status(401).json({
                success: false,
                message: 'Authorization header is required.',
            });
            return;
        } 

        const [
            scheme,
            token,
        ] = authorizationHeader.split(' ');

        if (scheme?.toLowerCase() !== 'bearer' || !token) {
            response.status(401).json({
                success: false,
                message: 'Invalid authorization header.',
            });

            return;
        }
 

        const jwtSecret = process.env.JWT_SECRET;
        if (!jwtSecret) {
            console.error('JWT_SECRET is not configured.',);
            response.status(500).json({
                success: false,
                message: 'Authentication configuration error.',
            });
            return;
        }
 
        let decoded: AccessTokenPayload;
        try {
            const payload = jwt.verify(token,jwtSecret);
            if (typeof payload === 'string') {
                response.status(401).json({
                    success: false,
                    message: 'Invalid access token.',
                });
                return;
            }
            decoded = payload as AccessTokenPayload;
        } catch (error) {
            if (error instanceof jwt.TokenExpiredError) {
                response.status(401).json({
                    success: false,
                    message: 'Access token has expired.',
                });
                return;
            }

            response.status(401).json({
                success: false,
                message: 'Invalid access token.',
            });
            return;
        }
 
        const userId = decoded.id ??decoded.userId;
        if (!userId) {
            response.status(401).json({
                success: false,
                message: 'Invalid access token payload.',
            });
            return;
        }
 
        const user =
            await prisma.user.findUnique({
                where: {
                    id: userId,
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
                message: 'User not found.',
            });
            return;
        }
 
        if (user.status !== 'ACTIVE') {
            response.status(403).json({
                success: false,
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
        console.error('Authentication middleware error:', error);
        response.status(500).json({
            success: false,
            message: 'Authentication failed.',
        });
    }
}
 
export function allowRoles(...allowedRoles: string[]) {
    return (
        request: AuthenticatedRequest,
        response: Response,
        next: NextFunction,
    ): void => { 
        if (!request.user) {
            response.status(401).json({
                success: false,
                message: 'Unauthorized.',
            });
            return;
        }
 
        if (!allowedRoles.includes(request.user.role)) {
            response.status(403).json({
                success: false,
                message: 'You do not have permission to perform this action.',
            });
            return;
        } 
        next();
    };
}