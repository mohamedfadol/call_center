import { Router } from 'express';

import prisma from '../../../shared/prisma';

import {
    getPlatformConfig,
} from './platform.config';

import platformAuthRouter from './auth/platform-auth.routes';

import {
    platformAuth,
    requirePlatformPermission,
} from './auth/platform-auth.middleware';

import {
    platformRateLimit,
} from './middleware/platform-rate-limit.middleware';

import organizationsRouter from './organizations/organization.routes';

import catalogRouter from './subscriptions/catalog.routes';
import subscriptionsRouter from './subscriptions/subscription.routes';
import billingRouter from './subscriptions/billing.routes';
import landingRouter from './landing/landing.routes';
import registrationRouter from './registrations/registration.routes';
import accessRouter from './access/access.routes';
const router = Router();

router.use((request, response, next) => {
    try {
        const config = getPlatformConfig();

        if (
            request.hostname.toLowerCase() !== config.host
        ) {
            response.status(404).json({
                success: false,
                code: 'NOT_FOUND',
            });
            return;
        }

        response.setHeader(
            'Cache-Control',
            'no-store',
        );

        next();

    } catch (error) {
        next(error);
    }
});

router.use(
    platformRateLimit('api', 120, 60),
);

router.use('/auth', platformAuthRouter);
router.use('/organizations', organizationsRouter);


router.get(
    '/dashboard',
    platformAuth,
    requirePlatformPermission('platform.dashboard.view'),
    async (_request, response, next) => {
        try {
            const [
                organizations,
                activeOrganizations,
                pendingOrganizations,
                suspendedOrganizations,
                rejectedOrganizations,
                users,
                activeUsers,
            ] = await Promise.all([
                prisma.organization.count(),

                prisma.organization.count({
                    where: { status: 'ACTIVE' },
                }),

                prisma.organization.count({
                    where: { status: 'PENDING' },
                }),

                prisma.organization.count({
                    where: { status: 'SUSPENDED' },
                }),

                prisma.organization.count({
                    where: { status: 'REJECTED' },
                }),

                prisma.user.count(),

                prisma.user.count({
                    where: {
                        status: 'ACTIVE',
                        organization: {
                            status: 'ACTIVE',
                        },
                    },
                }),
            ]);

            response.json({
                success: true,
                data: {
                    organizations: {
                        total: organizations,
                        active: activeOrganizations,
                        pending: pendingOrganizations,
                        suspended: suspendedOrganizations,
                        rejected: rejectedOrganizations,
                    },
                    users: {
                        total: users,
                        active: activeUsers,
                    },
                },
            });

        } catch (error) {
            next(error);
        }
    },
);

router.use('/subscriptions', subscriptionsRouter);
router.use('/billing', billingRouter);
router.use('/landing', landingRouter);
router.use('/registrations', registrationRouter);
router.use('/access', accessRouter);
router.use(catalogRouter);
export default router;