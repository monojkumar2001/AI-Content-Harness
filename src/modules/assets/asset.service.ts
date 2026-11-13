import path from 'node:path';
import { AppError } from '../../core/errors/AppError.js';
import {
  createAsset,
  getAssetById,
  getAssetsByJob,
  getAssetsByProject,
  type CreateAssetInput,
} from '../../database/repositories/asset.repository.js';
import { getJobById } from '../../database/repositories/job.repository.js';
import { getProjectById } from '../../database/repositories/project.repository.js';
import type { AssetRow } from '../../database/types.js';
import { assertPathInsideStorage } from '../../providers/image/storage/image-storage.js';
import { storageRoot } from '../../storage/paths.js';
import { assertUuid } from '../../utils/ids.js';
import { parseJson } from '../../utils/json.js';

export function serializeAsset(row: AssetRow) {
  const metadata = row.metadata
    ? parseJson<Record<string, unknown>>(row.metadata, {})
    : null;

  // Never expose secrets if a caller accidentally stored them.
  if (metadata) {
    delete metadata.apiKey;
    delete metadata.api_key;
    delete metadata.IMAGE_API_KEY;
    delete metadata.AI_API_KEY;
    delete metadata.VIDEO_API_KEY;
    delete metadata.TTS_API_KEY;
  }

  return {
    id: row.id,
    projectId: row.project_id,
    jobId: row.job_id,
    filename: row.filename,
    originalFilename: row.original_filename,
    filePath: row.file_path,
    fileType: row.file_type,
    mimeType: row.mime_type,
    fileSize: row.file_size,
    metadata,
    createdAt: row.created_at,
  };
}

export class AssetService {
  create(input: CreateAssetInput) {
    assertUuid(input.projectId, 'projectId');
    const project = getProjectById(input.projectId);
    if (!project) {
      throw new AppError(404, 'Project not found', { code: 'PROJECT_NOT_FOUND' });
    }
    if (input.jobId) {
      assertUuid(input.jobId, 'jobId');
      const job = getJobById(input.jobId);
      if (!job) {
        throw new AppError(404, 'Job not found', { code: 'JOB_NOT_FOUND' });
      }
      if (job.project_id !== input.projectId) {
        throw new AppError(400, 'Job does not belong to project', {
          code: 'JOB_PROJECT_MISMATCH',
        });
      }
    }
    return serializeAsset(createAsset(input));
  }

  getById(assetId: string) {
    assertUuid(assetId, 'assetId');
    const asset = getAssetById(assetId);
    if (!asset) {
      throw new AppError(404, 'Asset not found', { code: 'ASSET_NOT_FOUND' });
    }
    return serializeAsset(asset);
  }

  async resolveReadableFile(assetId: string): Promise<{
    absolutePath: string;
    mimeType: string;
    filename: string;
  }> {
    assertUuid(assetId, 'assetId');
    const asset = getAssetById(assetId);
    if (!asset) {
      throw new AppError(404, 'Asset not found', { code: 'ASSET_NOT_FOUND' });
    }

    const project = getProjectById(asset.project_id);
    if (!project) {
      throw new AppError(404, 'Project not found', { code: 'PROJECT_NOT_FOUND' });
    }
    if (asset.job_id) {
      const job = getJobById(asset.job_id);
      if (!job || job.project_id !== asset.project_id) {
        throw new AppError(403, 'Asset ownership check failed', {
          code: 'ASSET_OWNERSHIP_INVALID',
        });
      }
    }

    const candidate = path.isAbsolute(asset.file_path)
      ? asset.file_path
      : path.join(storageRoot(), asset.file_path);

    let absolutePath: string;
    try {
      absolutePath = await assertPathInsideStorage(candidate);
    } catch {
      throw new AppError(400, 'Invalid asset storage path', { code: 'ASSET_PATH_INVALID' });
    }

    // Ownership path check:
    // - Phase 5: {projectId}/{jobId}/images/...
    // - Legacy: jobs/{jobId}/...
    const relative = path.relative(storageRoot(), absolutePath).replace(/\\/g, '/');
    const parts = relative.split('/').filter(Boolean);
    const phase5Owned = parts[0] === asset.project_id;
    const legacyOwned =
      parts[0] === 'jobs' && Boolean(asset.job_id) && parts[1] === asset.job_id;
    if (!phase5Owned && !legacyOwned) {
      throw new AppError(400, 'Asset path does not match ownership rules', {
        code: 'ASSET_PATH_OWNERSHIP',
      });
    }

    return {
      absolutePath,
      mimeType: asset.mime_type,
      filename: asset.filename,
    };
  }

  listByJob(jobId: string) {
    assertUuid(jobId, 'jobId');
    const job = getJobById(jobId);
    if (!job) {
      throw new AppError(404, 'Job not found', { code: 'JOB_NOT_FOUND' });
    }
    return getAssetsByJob(jobId).map(serializeAsset);
  }

  listByProject(projectId: string) {
    assertUuid(projectId, 'projectId');
    const project = getProjectById(projectId);
    if (!project) {
      throw new AppError(404, 'Project not found', { code: 'PROJECT_NOT_FOUND' });
    }
    return getAssetsByProject(projectId).map(serializeAsset);
  }
}

export const assetService = new AssetService();
