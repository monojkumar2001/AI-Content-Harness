import type { Request, Response } from 'express';
import { rm } from 'node:fs/promises';
import { AppError } from '../../core/errors/AppError.js';
import { requireAuthenticatedUser } from '../auth/auth.middleware.js';
import { assertProjectPermission } from '../auth/authorization.service.js';
import { listUploadedVideos, saveUploadedVideo } from './video-upload.service.js';

export class VideoController {
  listByProject(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    const projectId = String(req.params.id);
    assertProjectPermission(projectId, auth.userId, 'assets.read');
    res.json({ success: true, data: listUploadedVideos(projectId) });
  }

  async upload(req: Request, res: Response): Promise<void> {
    const auth = requireAuthenticatedUser(req);
    const projectId =
      typeof req.body?.projectId === 'string' ? req.body.projectId : String(req.body?.projectId ?? '');
    if (!projectId) {
      throw new AppError(400, 'projectId is required', { code: 'INVALID_VIDEO_UPLOAD' });
    }
    assertProjectPermission(projectId, auth.userId, 'jobs.manage');

    const file = req.file;
    if (!file) {
      throw new AppError(400, 'MP4 file field "video" is required', {
        code: 'INVALID_VIDEO_UPLOAD',
      });
    }

    try {
      const asset = await saveUploadedVideo({
        projectId,
        originalFilename: file.originalname,
        mimeType: file.mimetype,
        tempPath: file.path,
      });
      res.status(201).json({ success: true, data: asset });
    } catch (error) {
      await rm(file.path, { force: true }).catch(() => undefined);
      throw error;
    }
  }
}

export const videoController = new VideoController();
