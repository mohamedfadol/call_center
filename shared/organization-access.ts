import prisma from './prisma';

export async function checkOrganizationAccess(
    organizationId: string,
) {
    const organization = await prisma.organization.findUnique({
        where: {
            id: organizationId,
        },
        select: {
            id: true,
            status: true,
        },
    });

    if (!organization) {
        return {
            allowed: false,
            code: 'ORGANIZATION_NOT_FOUND',
            message: 'Organization is unavailable.',
        };
    }

    if (organization.status !== 'ACTIVE') {
        return {
            allowed: false,
            code: `ORGANIZATION_${organization.status}`,
            message: 'Organization is not active.',
        };
    }

    return {
        allowed: true,
        code: 'ORGANIZATION_ACTIVE',
        message: 'Organization is active.',
    };
}