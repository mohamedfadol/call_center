import type {
  NextFunction,
  Request,
  Response,
} from 'express';

import jwt from 'jsonwebtoken';
import type {WebChatSessionPayload,} from './webchat.types';

export interface WebChatRequest extends Request {
  webChatSession?: WebChatSessionPayload;
}


export function webChatAuthMiddleware(
  request: WebChatRequest,
  response: Response,
  next: NextFunction,
) {
  try {
    const authorization = request.headers.authorization;

    if (!authorization || !authorization.startsWith('Bearer ')) {
      return response
        .status(401)
        .json({
          success: false,
          message: 'WebChat session token is required',
        });
    }

    const token = authorization.substring(7).trim();
    if (!token) {
      return response
        .status(401)
        .json({
          success: false,
          message: 'WebChat session token is required',
        });
    }

    const secret = process.env.WEBCHAT_JWT_SECRET ?? process.env.JWT_SECRET;

    if (!secret) {
      throw new Error('WEBCHAT_JWT_SECRET or JWT_SECRET is not configured',);
    }

    const payload = jwt.verify(token,secret,) as WebChatSessionPayload;
    if (payload.type !== 'WEBCHAT_VISITOR') {
      return response
        .status(401)
        .json({
          success: false,
          message: 'Invalid WebChat token',
        });
    }

    request.webChatSession = payload;
    return next();
  } catch (error) {
    console.error('WebChat authentication error:', error,);

    return response
      .status(401)
      .json({
        success: false,
        message: 'Invalid or expired WebChat session',
      });
  }
}