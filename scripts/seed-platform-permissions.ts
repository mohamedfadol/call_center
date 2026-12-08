import 'dotenv/config';

import prisma from '../shared/prisma';

import type {
    PlatformUserRole,
} from '../generated/prisma/client';

const permissions = [
    ['platform.registrations.view', 'View registrations'],
    ['platform.registrations.create', 'Create registrations'],
    ['platform.registrations.update', 'Update registrations'],
    ['platform.registrations.delete', 'Delete registrations'],
    ['platform.registrations.approve', 'Approve registrations'],
    ['platform.registrations.reject', 'Reject registrations'],
    ['platform.registrations.history', 'History registrations'],
    ['platform.dashboard.view', 'View dashboard'],
    ['platform.organizations.view', 'View organizations'],
    ['platform.organizations.create', 'Create organizations'],
    ['platform.organizations.update', 'Update organizations'],
    ['platform.organizations.users.view', 'View organization users'],
    ['platform.organizations.approve', 'Approve organizations'],
    ['platform.organizations.reject', 'Reject organizations'],
    ['platform.organizations.suspend', 'Suspend organizations'],
    ['platform.organizations.activate', 'Activate organizations'],
    ['platform.plans.view', 'View plans'],
    ['platform.plans.create', 'Create plans'],
    ['platform.plans.update', 'Update plans'],
    ['platform.plans.publish', 'plans publish'],
    ['platform.plans.unpublish', 'plans unpublish'],
    ['platform.plans.archive', 'plans archive'],
    ['platform.features.view', 'features view'],
    ['platform.features.create', 'features create'],
    ['platform.features.update', 'features update'],
    ['platform.plans.delete', 'Delete plans'],
    ['platform.subscriptions.view', 'View subscriptions'],
    ['platform.subscriptions.manage', 'Manage subscriptions'],
    ['platform.subscriptions.create', 'Create subscriptions'],
    ['platform.subscriptions.activate', 'Activate subscriptions'],
    ['platform.subscriptions.trial', 'Trial subscriptions'],
    ['platform.subscriptions.renew', 'Renew subscriptions'],
    ['platform.subscriptions.suspend', 'Suspend subscriptions'],
    ['platform.subscriptions.resume', 'Resume subscriptions'],
    ['platform.subscriptions.cancel', 'Cancel subscriptions'],
    ['platform.subscriptions.expire', 'Expire subscriptions'],

    ['platform.billing.view', 'View billing'],
    ['platform.billing.manage', 'Manage billing'],
    ['platform.billing.create', 'Create invoices'],
    ['platform.billing.issue', 'Issue invoices'],
    ['platform.billing.void', 'Void draft invoices'],
    ['platform.billing.payments.view', 'View payments'],
    ['platform.billing.payments.create', 'Create payments'],
    ['platform.billing.payments.confirm', 'Confirm payments'],
    ['platform.billing.payments.reject', 'Reject payments'],
    ['platform.billing.settings', 'Configure billing tax'],
    ['platform.users.view', 'View platform users'],
    ['platform.users.manage', 'Manage platform users'],
    ['platform.permissions.view', 'View permissions'],
    ['platform.permissions.manage', 'Manage permissions'],
    ['platform.landing.view', 'View landing page'],
    ['platform.landing.manage', 'Manage landing page'],
    ['platform.email.manage', 'Manage email templates'],
    ['platform.audit.view', 'View audit logs'],
    ['platform.settings.manage', 'Manage settings'],
] as const;

const rolePermissions: Record<
    PlatformUserRole,
    string[]
> = {
    OWNER: permissions.map(item => item[0]),

    ADMIN: [
        'platform.dashboard.view',
        'platform.organizations.view',
        'platform.organizations.approve',
        'platform.organizations.reject',
        'platform.organizations.suspend',
        'platform.organizations.activate',
        'platform.plans.view',
        'platform.subscriptions.view',
        'platform.audit.view',
    ],

    SUPPORT: [
        'platform.dashboard.view',
        'platform.organizations.view',
        'platform.plans.view',
    ],

    BILLING: [
        'platform.dashboard.view',
        'platform.organizations.view',
        'platform.plans.view',
        'platform.subscriptions.view',
        'platform.subscriptions.manage',
        'platform.billing.view',
        'platform.billing.manage',
    ],
};

async function main() {
    if (
        !['staging', 'development'].includes(
            process.env.APP_ENV ?? '',
        ) ||
        process.env.ALLOW_DEMO_SEED !== 'true'
    ) {
        throw new Error('Seeder is not allowed.');
    }

    const database = process.env.DATABASE_URL
        ? decodeURIComponent(
            new URL(process.env.DATABASE_URL)
                .pathname.replace(/^\//, ''),
        )
        : process.env.DATABASE_NAME;

    if (
        !database ||
        database !== process.env.DEMO_SEED_DATABASE
    ) {
        throw new Error('Unexpected database.');
    }

    await prisma.$transaction(async tx => {
        for (const [code, name] of permissions) {
            await tx.platformPermission.upsert({
                where: { code },
                update: {},
                create: {
                    code,
                    name,
                },
            });
        }

        for (const [role, codes] of Object.entries(
            rolePermissions,
        )) {
            const records =
                await tx.platformPermission.findMany({
                    where: {
                        code: {
                            in: codes,
                        },
                    },
                });

            for (const permission of records) {
                await tx.platformRolePermission.upsert({
                    where: {
                        role_permissionId: {
                            role: role as PlatformUserRole,
                            permissionId: permission.id,
                        },
                    },
                    update: {},
                    create: {
                        role: role as PlatformUserRole,
                        permissionId: permission.id,
                    },
                });
            }
        }
    });

    console.log('Platform permissions seeded successfully.');
    console.log('Permissions:', permissions.length);
}

main()
    .catch(error => {
        console.error(error);
        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect();
    });