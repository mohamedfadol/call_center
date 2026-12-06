import type { RequestHandler } from 'express';
import { AppError } from './app-error';

import type { NextFunction, Response } from 'express';
import type { AuthenticatedRequest } from './auth.middleware';

export type Actor = { userId: string; organizationId: string; role: string }; 
export function actorOf(locals: Record<string, any>): Actor {
  const a = locals.auth as Partial<Actor> | undefined;
  if (!a?.userId || !a.organizationId || !a.role) throw new AppError('Unauthorized' , 401, 'UNAUTHORIZED');
  return a as Actor;
}

 
export function requireManager(
    request: AuthenticatedRequest,
    response: Response,
    next: NextFunction,
): void {
    const user = request.user;

    if (!user) {
        response.status(401).json({
            success: false,
            message: 'Authentication required.',
        });
        return;
    }

    if (!user.organizationId) {
        response.status(403).json({
            success: false,
            message: 'Organization access is required.',
        });
        return;
    }

    const allowedRoles = [
        'SUPER_ADMIN',
        'ADMIN',
        'SUPERVISOR',
    ];

    if (!allowedRoles.includes(user.role)) {
        response.status(403).json({
            success: false,
            message: 'You do not have permission to manage teams.',
        });
        return;
    }
 
    response.locals.auth = {
        userId: user.id,
        organizationId: user.organizationId,
        role: user.role,
    } satisfies Actor;

    next();
}     
