import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../../core/errors/AppError.js';
import { authService, extractBearerToken } from './auth.service.js';
import type { AuthenticatedRequestUser } from './auth.types.js';

declare global {
  namespace Express {
    interface Request {
      auth?: AuthenticatedRequestUser;
    }
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  try {
    // Never accept tokens from query parameters.
    if (typeof req.query.access_token === 'string' || typeof req.query.token === 'string') {
      throw new AppError(400, 'Tokens must be sent via Authorization header only', {
        code: 'TOKEN_IN_QUERY_REJECTED',
      });
    }
    const token = extractBearerToken(req.header('authorization') ?? undefined);
    if (!token) {
      throw new AppError(401, 'Authentication required', { code: 'UNAUTHENTICATED' });
    }
    const identity = authService.resolveSession(token);
    req.auth = identity;
    next();
  } catch (error) {
    next(error);
  }
}

export function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
  try {
    if (typeof req.query.access_token === 'string' || typeof req.query.token === 'string') {
      throw new AppError(400, 'Tokens must be sent via Authorization header only', {
        code: 'TOKEN_IN_QUERY_REJECTED',
      });
    }
    const token = extractBearerToken(req.header('authorization') ?? undefined);
    if (token) {
      req.auth = authService.resolveSession(token);
    }
    next();
  } catch (error) {
    next(error);
  }
}

export function requireAuthenticatedUser(req: Request): AuthenticatedRequestUser {
  if (!req.auth) {
    throw new AppError(401, 'Authentication required', { code: 'UNAUTHENTICATED' });
  }
  return req.auth;
}
