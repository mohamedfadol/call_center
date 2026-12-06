import type { Request, Response, NextFunction } from 'express';
import { getAuthorization, hasPermission, type Authorization } from './permission.service';
import type { PermissionKey } from './permission-catalog';

type RequestWithIdentity = Request & { user?: { id: string; organizationId: string } };
export async function loadAuthorization(req: RequestWithIdentity, res: Response, next: NextFunction) {
  if (!req.user) { 
    res.status(401).json({ success: false, code: 'UNAUTHORIZED' }); 
    return; 
  }
  try {
    const context = await getAuthorization(req.user.id, req.user.organizationId);
    if (!context) { 
      res.status(403).json({ success: false, code: 'ACCOUNT_UNAVAILABLE' }); 
      return; 
    }
    res.locals.authorization = context;
    next();
  } catch (error) { next(error); }
}

export function requirePermission(key: PermissionKey) {
  return (_req: Request, res: Response, next: NextFunction) => {
    const context = res.locals.authorization as Authorization | undefined;
    if (!context || !hasPermission(context, key)) { 
      res.status(403).json({ success: false, code: 'PERMISSION_DENIED' }); 
      return; 
    }
    next();
  };
}

export function requirePlatformAdmin(_req: Request, res: Response, next: NextFunction) {
  if (res.locals.authorization?.platformAdmin !== true) { 
    res.status(403).json({ success: false, code: 'PLATFORM_ACCESS_DENIED' }); 
    return; 
  }
  next();
}
