import type {
    Response,
    NextFunction,
} from 'express';

import prisma from '../../../../shared/prisma';

import type {
    AuthenticatedRequest,
} from '../../../middleware/auth.middleware';

export async function requireActiveOrganization(
    request: AuthenticatedRequest,
    response: Response,
    next: NextFunction,
): Promise<void> {
    try {
        const organizationId =
            request.user?.organizationId;

        if (!organizationId) {
            response.status(401).json({
                success: false,
                code: 'UNAUTHORIZED',
                message: 'Authentication is required.',
            });

            return;
        }

        const organization =
            await prisma.organization.findUnique({
                where: {
                    id: organizationId,
                },
                select: {
                    id: true,
                    status: true,
                },
            });

        if (!organization) {
            response.status(403).json({
                success: false,
                code: 'ORGANIZATION_NOT_FOUND',
                message: 'Organization is unavailable.',
            });

            return;
        }

        if (organization.status !== 'ACTIVE') {
            response.status(403).json({
                success: false,
                code: `ORGANIZATION_${organization.status}`,
                message: 'Organization is not active.',
                status: organization.status,
            });

            return;
        }

        next();

    } catch (error) {
        next(error);
    }
}