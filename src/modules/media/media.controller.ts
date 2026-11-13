import type { Request, Response } from 'express';
import { requireAuthenticatedUser } from '../auth/auth.middleware.js';
import { assertJobAccess } from '../auth/authorization.service.js';
import { mediaService } from './media.service.js';

export class MediaController {
  async getAssemblyStatus(_req: Request, res: Response): Promise<void> {
    const data = await mediaService.getAssemblyStatus();
    res.json({ success: true, data });
  }

  getCompositionStatus(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    const jobId = String(req.params.jobId ?? '');
    assertJobAccess(jobId, auth.userId, 'assets.read');
    const data = mediaService.getCompositionStatus(jobId);
    res.json({ success: true, data });
  }
}

export const mediaController = new MediaController();
