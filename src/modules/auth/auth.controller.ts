import type { Request, Response } from 'express';
import { authService, extractBearerToken } from './auth.service.js';
import { requireAuthenticatedUser } from './auth.middleware.js';

function clientMeta(req: Request): { ip?: string; userAgent?: string; rateKey?: string } {
  const forwarded = req.header('x-forwarded-for');
  const ip = forwarded?.split(',')[0]?.trim() || req.ip || req.socket.remoteAddress || undefined;
  const userAgent = req.header('user-agent') || undefined;
  const meta: { ip?: string; userAgent?: string; rateKey?: string } = {
    rateKey: ip ?? 'unknown',
  };
  if (ip) meta.ip = ip;
  if (userAgent) meta.userAgent = userAgent;
  return meta;
}

export class AuthController {
  async register(req: Request, res: Response): Promise<void> {
    const data = await authService.register(req.body, clientMeta(req));
    res.status(201).json({ success: true, data });
  }

  async login(req: Request, res: Response): Promise<void> {
    const data = await authService.login(req.body, clientMeta(req));
    res.json({ success: true, data });
  }

  logout(req: Request, res: Response): void {
    const token = extractBearerToken(req.header('authorization') ?? undefined);
    const data = authService.logout(token);
    res.json({ success: true, data });
  }

  me(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    const data = authService.me(auth.userId);
    res.json({ success: true, data });
  }

  claimLegacy(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    const data = authService.claimLegacyProjects(auth.userId);
    res.json({ success: true, data });
  }
}

export const authController = new AuthController();
