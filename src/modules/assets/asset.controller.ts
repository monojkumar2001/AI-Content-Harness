import type { Request, Response } from 'express';
import { requireAuthenticatedUser } from '../auth/auth.middleware.js';
import {
  assertAssetAccess,
  assertJobAccess,
  assertProjectPermission,
} from '../auth/authorization.service.js';
import { assetService } from './asset.service.js';

export class AssetController {
  listByJob(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    assertJobAccess(String(req.params.jobId), auth.userId, 'assets.read');
    const assets = assetService.listByJob(String(req.params.jobId));
    res.json({ success: true, data: assets });
  }

  listByProject(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    assertProjectPermission(String(req.params.projectId), auth.userId, 'assets.read');
    const assets = assetService.listByProject(String(req.params.projectId));
    res.json({ success: true, data: assets });
  }

  getById(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    assertAssetAccess(String(req.params.assetId), auth.userId, 'assets.read');
    const asset = assetService.getById(String(req.params.assetId));
    res.json({ success: true, data: asset });
  }

  async getFile(req: Request, res: Response): Promise<void> {
    const auth = requireAuthenticatedUser(req);
    assertAssetAccess(String(req.params.assetId), auth.userId, 'assets.read');
    const file = await assetService.resolveReadableFile(String(req.params.assetId));
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${file.filename}"`);
    res.sendFile(file.absolutePath);
  }
}

export const assetController = new AssetController();
