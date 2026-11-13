import type { Request, Response } from 'express';
import { requireAuthenticatedUser } from '../auth/auth.middleware.js';
import { assertJobAccess } from '../auth/authorization.service.js';
import { musicService } from './music.service.js';

export class MusicController {
  async assign(req: Request, res: Response): Promise<void> {
    const auth = requireAuthenticatedUser(req);
    const jobId =
      req.body && typeof req.body === 'object' && 'jobId' in req.body
        ? String((req.body as { jobId: unknown }).jobId)
        : '';
    if (jobId) {
      assertJobAccess(jobId, auth.userId, 'jobs.manage');
    }
    const asset = await musicService.assignMusicAsset(req.body);
    res.status(201).json({ success: true, data: asset });
  }
}

export const musicController = new MusicController();
