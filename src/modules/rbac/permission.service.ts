import { prisma } from '../../../shared/prisma';
import { PERMISSIONS, PLATFORM_ONLY, type PermissionKey } from './permission-catalog';

export async function getAuthorization(userId: string, organizationId: string) {
  const user = await prisma.user.findFirst({
    where: { id: userId, organizationId, status: 'ACTIVE' },
    select: { id: true, organizationId: true, role: true,
      roleAssignments: { select: { organizationId: true, role: { select: {
        organizationId: true, name: true, permissions: { select: { permission: { select: { key: true } } } }
      } } } }
    }
  });

  if (!user) return null;
  const assignments = user.roleAssignments.filter(a => a.organizationId === organizationId && a.role.organizationId === organizationId);
  const granted = new Set(assignments.flatMap(a => a.role.permissions.map(p => p.permission.key)));
  const permissions = PERMISSIONS.filter(key => !PLATFORM_ONLY.has(key) && granted.has(key));

  return { 
    userId: user.id, 
    organizationId: user.organizationId, 
    platformAdmin: user.role === 'SUPER_ADMIN', 
    roles: assignments.map(a => a.role.name), 
    permissions 
  };
}

export type Authorization = NonNullable<Awaited<ReturnType<typeof getAuthorization>>>;

export function hasPermission(context: Authorization, key: PermissionKey): boolean {
  return PLATFORM_ONLY.has(key) ? context.platformAdmin : context.permissions.includes(key);
}

export function tenantScope(context: Authorization) {
  return { organizationId: context.organizationId };
}
