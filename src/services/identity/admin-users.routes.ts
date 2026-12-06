
import {
  Router,
  type NextFunction,
  type Response,
} from 'express';
import { z } from 'zod';
import bcrypt from 'bcryptjs';

import { prisma } from '../../../shared/prisma';
import {
  authMiddleware,
  allowRoles,
  type AuthRequest,
} from '../../../shared/auth';

const router = Router();

const userRoleSchema = z.enum([
  'SUPER_ADMIN',
  'ADMIN',
  'SUPERVISOR',
  'AGENT',
]);

const userStatusSchema = z.enum([
  'ACTIVE',
  'SUSPENDED',
]);

const createUserSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.email().trim().toLowerCase(),
  password: z.string().min(12).max(128),
  role: userRoleSchema,
  status: userStatusSchema.default('ACTIVE'),
});

const updateUserSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  email: z.email().trim().toLowerCase().optional(),
  role: userRoleSchema.optional(),
  status: userStatusSchema.optional(),
}).strict().refine(data => Object.keys(data).length > 0, 'At least one field is required.');

const changeRoleSchema = z.object({role: userRoleSchema});

const updateUserStatusSchema = z.object({status: userStatusSchema});

const listUsersSchema = z.object({
  role: userRoleSchema.optional(),
  status: userStatusSchema.optional(),
});

const publicUserSelect = {
  id: true,
  organizationId: true,
  name: true,
  email: true,
  role: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  roleAssignments: { select: { roleId: true, role: { select: { name: true } } } },
} as const;

function unauthorized(response: Response) {
  return response.status(401).json({
    success: false,
    message: 'Authentication is required.',
    code: 'UNAUTHORIZED',
  });
}

function validationError(response: Response,errors: unknown) 
{
  return response.status(422).json({
    success: false,
    message: 'Invalid user information.',
    code: 'VALIDATION_ERROR',
    errors,
  });
}

function forbidden(response: Response, message = 'You are not allowed to manage this user.') 
{
  return response.status(403).json({
    success: false,
    message,
    code: 'FORBIDDEN',
  });
}

function notFound(response: Response) {
  return response.status(404).json({
    success: false,
    message: 'User was not found.',
    code: 'USER_NOT_FOUND',
  });
}

function canManageTarget(
  actorRole: string,
  targetRole: string,
  requestedRole?: string,
) {
  if (actorRole === 'ADMIN' && targetRole === 'SUPER_ADMIN') {
    return false;
  }

  if (requestedRole === 'SUPER_ADMIN' && actorRole !== 'SUPER_ADMIN') {
    return false;
  }

  return true;
}

async function findOrganizationUser(organizationId: string,userId: string) {
  return prisma.user.findFirst({
    where: {
      id: userId,
      organizationId,
    },
  });
}

async function hasAnotherActiveSuperAdmin(
  organizationId: string,
  excludedUserId: string,
) {
  const count = await prisma.user.count({
    where: {
      organizationId,
      role: 'SUPER_ADMIN',
      status: 'ACTIVE',
      id: { not: excludedUserId },
    },
  });

  return count > 0;
}

async function emailExists(
  organizationId: string,
  email: string,
  excludedUserId?: string,
) {
  const user = await prisma.user.findFirst({
    where: {
      organizationId,
      email,
      ...(excludedUserId ? { id: { not: excludedUserId } } : {}),
    },
    select: { id: true },
  });

  return Boolean(user);
}
 
router.get(
  '/',
  authMiddleware,
  allowRoles('SUPER_ADMIN', 'ADMIN', 'SUPERVISOR'),
  async (
    request: AuthRequest,
    response: Response,
    next: NextFunction,
  ) => {
    try {
      if (!request.user) return unauthorized(response);
      const parsed = listUsersSchema.safeParse(request.query);
      if (!parsed.success) {
        return validationError(
          response,
          parsed.error.flatten(),
        );
      }

      const users = await prisma.user.findMany({
        where: {
          organizationId: request.user.organizationId,
          ...(parsed.data.role ? { role: parsed.data.role } : {}),
          ...(parsed.data.status ? { status: parsed.data.status } : {}),
        },
        select: publicUserSelect,
        orderBy: { createdAt: 'desc' },
      });

      return response.status(200).json({
        success: true,
        data: users,
      });
    } catch (error) {
      console.error('List users error:', error);
      return next(error);
    }
  },
);
 
router.post(
  '/',
  authMiddleware,
  allowRoles('SUPER_ADMIN', 'ADMIN'),
  async (
    request: AuthRequest,
    response: Response,
    next: NextFunction,
  ) => {
    try {
      if (!request.user) return unauthorized(response);

      const parsed = createUserSchema.safeParse(request.body);
      if (!parsed.success) {
        return validationError(
          response,
          parsed.error.flatten(),
        );
      }

      const data = parsed.data;
      const organizationId = request.user.organizationId;

      if (data.role === 'SUPER_ADMIN' && request.user.role !== 'SUPER_ADMIN') {
        return forbidden(response,'Only a Super Admin can create a Super Admin.');
      }

      if (await emailExists(organizationId, data.email)) {
        return response.status(409).json({
          success: false,
          message: 'A user with this email already exists.',
          code: 'EMAIL_ALREADY_EXISTS',
        });
      }

      const passwordHash = await bcrypt.hash(data.password, 12);
      const user = await prisma.user.create({
        data: {
          organizationId,
          name: data.name,
          email: data.email,
          passwordHash,
          role: data.role,
          status: data.status,
        },
        select: publicUserSelect,
      });

      return response.status(201).json({
        success: true,
        message: 'User created successfully.',
        data: user,
      });
    } catch (error) {
      console.error('Create user error:', error);
      return next(error);
    }
  },
);

router.patch(
  '/:userId/status',
  authMiddleware,
  allowRoles('SUPER_ADMIN', 'ADMIN'),
  async (
    request: AuthRequest,
    response: Response,
    next: NextFunction,
  ) => {
    try {
      if (!request.user) return unauthorized(response);

      const parsed = updateUserStatusSchema.safeParse(request.body);
      if (!parsed.success) {
        return validationError(
          response,
          parsed.error.flatten(),
        );
      }

      const userId = String(request.params.userId);
      const organizationId = request.user.organizationId;
      const targetUser = await findOrganizationUser(organizationId, userId);
      if (!targetUser) return notFound(response);

      if (!canManageTarget(request.user.role,targetUser.role)) {
        return forbidden(response);
      }

      if (targetUser.id === request.user.id && parsed.data.status === 'SUSPENDED') {
        return response.status(422).json({
          success: false,
          message: 'You cannot suspend your own account.',
          code: 'CANNOT_SUSPEND_SELF',
        });
      }

      if (
        targetUser.role === 'SUPER_ADMIN' &&
        targetUser.status === 'ACTIVE' &&
        parsed.data.status === 'SUSPENDED' &&
        !(await hasAnotherActiveSuperAdmin(organizationId,targetUser.id))
      ) {
        return response.status(422).json({
          success: false,
          message: 'The last active Super Admin cannot be suspended.',
          code: 'LAST_SUPER_ADMIN',
        });
      }

      const updatedUser = await prisma.user.update({
        where: { id: targetUser.id },
        data: { status: parsed.data.status },
        select: publicUserSelect,
      });

      return response.status(200).json({
        success: true,
        message: parsed.data.status === 'ACTIVE' ? 'User activated successfully.' : 'User deactivated successfully.',
        data: updatedUser,
      });
    } catch (error) {
      console.error('Update user status error:', error);
      return next(error);
    }
  },
);
 
router.patch(
  '/:userId/role',
  authMiddleware,
  allowRoles('SUPER_ADMIN', 'ADMIN'),
  async (
    request: AuthRequest,
    response: Response,
    next: NextFunction,
  ) => {
    try {
      if (!request.user) return unauthorized(response);
      const parsed = changeRoleSchema.safeParse(request.body);
      if (!parsed.success) {
        return validationError(
          response,
          parsed.error.flatten(),
        );
      }

      const userId = String(request.params.userId);
      const organizationId = request.user.organizationId;
      const targetUser = await findOrganizationUser(organizationId, userId);
      if (!targetUser) return notFound(response);
      if (!canManageTarget(request.user.role, targetUser.role, parsed.data.role)) {
        return forbidden(response);
      }

      if (targetUser.id === request.user.id) {
        return response.status(422).json({
          success: false,
          message: 'You cannot change your own role.',
          code: 'CANNOT_CHANGE_OWN_ROLE',
        });
      }

      if (
        targetUser.role === 'SUPER_ADMIN' &&
        targetUser.status === 'ACTIVE' &&
        parsed.data.role !== 'SUPER_ADMIN' &&
        !(await hasAnotherActiveSuperAdmin(organizationId, targetUser.id))
      ) {
        return response.status(422).json({
          success: false,
          message: 'The last active Super Admin cannot be demoted.',
          code: 'LAST_SUPER_ADMIN',
        });
      }

      const updatedUser = await prisma.user.update({
        where: { id: targetUser.id },
        data: { role: parsed.data.role },
        select: publicUserSelect,
      });

      return response.status(200).json({
        success: true,
        message: 'User role updated successfully.',
        data: updatedUser,
      });
    } catch (error) {
      console.error('Change user role error:', error);
      return next(error);
    }
  },
);
 
router.patch(
  '/:userId',
  authMiddleware,
  allowRoles('SUPER_ADMIN', 'ADMIN'),
  async (request: AuthRequest,response: Response,next: NextFunction) => {
    try {
      if (!request.user) return unauthorized(response);

      const parsed = updateUserSchema.safeParse(request.body);

      if (!parsed.success) {
        return validationError(response, parsed.error.flatten());
      }

      const userId = String(request.params.userId);
      const organizationId = request.user.organizationId;
      const data = parsed.data;
      const targetUser = await findOrganizationUser(organizationId, userId);
      if (!targetUser) return notFound(response);

      if (!canManageTarget(request.user.role, targetUser.role,data.role)) {
        return forbidden(response);
      }

      if (targetUser.id === request.user.id) {
        if ((data.role && data.role !== targetUser.role) || data.status === 'SUSPENDED') {
          return response.status(422).json({
            success: false,
            message: 'You cannot change your own role or suspend yourself.',
            code: 'CANNOT_MODIFY_SELF_ACCESS',
          });
        }
      }

      if (
        targetUser.role === 'SUPER_ADMIN' && targetUser.status === 'ACTIVE' &&
        ((data.role && data.role !== 'SUPER_ADMIN') || data.status === 'SUSPENDED') && !(await hasAnotherActiveSuperAdmin(organizationId, targetUser.id))
      ) {
        return response.status(422).json({
          success: false,
          message: 'The last active Super Admin must be preserved.',
          code: 'LAST_SUPER_ADMIN',
        });
      }

      if (data.email && data.email !== targetUser.email && await emailExists(organizationId,data.email,targetUser.id)) {
        return response.status(409).json({
          success: false,
          message: 'A user with this email already exists.',
          code: 'EMAIL_ALREADY_EXISTS',
        });
      }

      const updatedUser = await prisma.user.update({
        where: { id: targetUser.id },
        data: {
          ...(data.name !== undefined
            ? { name: data.name }
            : {}),
          ...(data.email !== undefined
            ? { email: data.email }
            : {}),
          ...(data.role !== undefined
            ? { role: data.role }
            : {}),
          ...(data.status !== undefined
            ? { status: data.status }
            : {}),
        },
        select: publicUserSelect,
      });

      return response.status(200).json({
        success: true,
        message: 'User updated successfully.',
        data: updatedUser,
      });
    } catch (error) {
      console.error('Update user error:', error);
      return next(error);
    }
  },
);
 
router.delete(
  '/:userId',
  authMiddleware,
  allowRoles('SUPER_ADMIN', 'ADMIN'),
  async (
    request: AuthRequest,
    response: Response,
    next: NextFunction,
  ) => {
    try {
      if (!request.user) return unauthorized(response);

      const userId = String(request.params.userId);
      const organizationId = request.user.organizationId;
      const targetUser = await findOrganizationUser(organizationId, userId);
      if (!targetUser) return notFound(response);

      if (!canManageTarget(request.user.role,targetUser.role)) {
        return forbidden(response);
      }

      if (targetUser.id === request.user.id) {
        return response.status(422).json({
          success: false,
          message: 'You cannot delete your own account.',
          code: 'CANNOT_DELETE_SELF',
        });
      }

      if (targetUser.role === 'SUPER_ADMIN' && targetUser.status === 'ACTIVE' && !(await hasAnotherActiveSuperAdmin(organizationId, targetUser.id))) {
        return response.status(422).json({
          success: false,
          message: 'The last active Super Admin cannot be deleted.',
          code: 'LAST_SUPER_ADMIN',
        });
      }
 
      const updatedUser = await prisma.user.update({
        where: { id: targetUser.id },
        data: { status: 'SUSPENDED' },
        select: publicUserSelect,
      });

      return response.status(200).json({
        success: true,
        message: 'User deactivated and access removed successfully.',
        data: updatedUser,
      });
    } catch (error) {
      console.error('Delete user error:', error);
      return next(error);
    }
  },
);

export default router;
