import 'dotenv/config';

import bcrypt from 'bcryptjs';
import prisma from '../shared/prisma';

import type {
    OrganizationStatus,
    UserStatus,
    UserRole,
} from '../generated/prisma/client';

function validateEnvironment(): void {
    const appEnv = process.env.APP_ENV;
    if (appEnv !== 'staging' && appEnv !== 'development') {
        throw new Error('Seeder is allowed only in staging or development.',);
    }

    if (process.env.ALLOW_DEMO_SEED !== 'true') {
        throw new Error('ALLOW_DEMO_SEED must be enabled.',);
    }

    const databaseName = process.env.DATABASE_URL ? decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.replace(/^\//, '')) : process.env.DATABASE_NAME;
    if (!databaseName || databaseName !== process.env.DEMO_SEED_DATABASE) {
        throw new Error(
            'Database does not match DEMO_SEED_DATABASE.',
        );
    }
}

function requiredEnv(name: string): string {
    const value = process.env[name]?.trim();

    if (!value) {
        throw new Error(`${name} is required.`);
    }

    return value;
}

const organizations: {
    name: string;
    slug: string;
    status: OrganizationStatus;
}[] = [
    {
        name: 'Demo PriFit',
        slug: 'demo-prifit',
        status: 'ACTIVE',
    },
    {
        name: 'Demo CaterMe',
        slug: 'demo-caterme',
        status: 'ACTIVE',
    },
    {
        name: 'Demo AssistMe',
        slug: 'demo-assistme',
        status: 'PENDING',
    },
    {
        name: 'Demo Tiara',
        slug: 'demo-tiara',
        status: 'SUSPENDED',
    },
];

async function main(): Promise<void> {
    validateEnvironment();
    const ownerEmail = requiredEnv('SEED_PLATFORM_OWNER_EMAIL').toLowerCase();
    const ownerPassword = requiredEnv('SEED_PLATFORM_OWNER_PASSWORD');
    const demoPassword = requiredEnv('SEED_DEMO_USER_PASSWORD');
    if (ownerPassword.length < 12 || demoPassword.length < 12) {
        throw new Error('Seeder passwords must have at least 12 characters.');
    }

    const ownerPasswordHash = await bcrypt.hash(ownerPassword, 12);
    const demoPasswordHash = await bcrypt.hash(demoPassword, 12);

    await prisma.$transaction(async (tx) => {
        await tx.platformUser.upsert({
            where: {
                email: ownerEmail,
            },
            update: {},
            create: {
                name: 'Platform Owner',
                email: ownerEmail,
                passwordHash: ownerPasswordHash,
                role: 'OWNER',
                status: 'ACTIVE',
            },
        });

        for (const item of organizations) {
            const organization =
                await tx.organization.upsert({
                    where: {
                        slug: item.slug,
                    },
                    update: {},
                    create: {
                        name: item.name,
                        slug: item.slug,
                        status: item.status,
                    },
                });

            const status: UserStatus = organization.status === 'ACTIVE' ? 'ACTIVE' : organization.status === 'PENDING' ? 'PENDING' : 'SUSPENDED';
            const users: {
                name: string;
                prefix: string;
                role: UserRole;
            }[] = [
                {
                    name: 'Super Admin',
                    prefix: 'admin',
                    role: 'SUPER_ADMIN',
                },
                {
                    name: 'Supervisor',
                    prefix: 'supervisor',
                    role: 'SUPERVISOR',
                },
                ...Array.from(
                    { length: 5 },
                    (_, index) => ({
                        name: `Agent ${index + 1}`,
                        prefix: `agent${index + 1}`,
                        role: 'AGENT' as const,
                    }),
                ),
            ];

            for (const itemUser of users) {
                const email = `${itemUser.prefix}@${item.slug}.example`;
                await tx.user.upsert({
                    where: {
                        organizationId_email: {
                            organizationId: organization.id, email,
                        },
                    },
                    update: {},
                    create: {
                        organizationId: organization.id,
                        name: itemUser.name,
                        email,
                        passwordHash: demoPasswordHash,
                        role: itemUser.role,
                        status,
                        emailVerifiedAt: status === 'ACTIVE' ? new Date() : null,
                    },
                });
            }
        }
    }, {
        timeout: 30000,
    });

    console.log('SaaS foundation seeder completed.');
    console.log('Organizations: 4');
    console.log('Organization demo users: 28');
    console.log('Platform owner:', ownerEmail);
}

main()
    .catch((error) => {
        console.error('Seeder failed:', error);
        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect();
    });