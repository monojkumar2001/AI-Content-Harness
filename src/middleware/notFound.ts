import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../core/errors/AppError.js';

export function notFound(req: Request, _res: Response, next: NextFunction): void {
  next(new AppError(404, `Route not found: ${req.method} ${req.originalUrl}`, { code: 'NOT_FOUND' }));
}
