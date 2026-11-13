import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../../config/env.js';
import { AppError } from '../../core/errors/AppError.js';
import { getAssetsByProject } from '../../database/repositories/asset.repository.js';
import { getProjectById } from '../../database/repositories/project.repository.js';
import { validateImageBytes } from '../../providers/image/validation/image-file.js';
import { storageRoot } from '../../storage/paths.js';
import { assertUuid } from '../../utils/ids.js';
import { parseJson } from '../../utils/json.js';
import { assetService, serializeAsset } from '../assets/asset.service.js';

function isCharacterMetadata(metadata: Record<string, unknown> | null): boolean {
  if (!metadata) return false;
  return metadata.role === 'character_reference' || metadata.assetRole === 'character_reference';
}

export function listUploadedCharacters(projectId: string) {
  assertUuid(projectId, 'projectId');
  const project = getProjectById(projectId);
  if (!project) {
    throw new AppError(404, 'Project not found', { code: 'PROJECT_NOT_FOUND' });
  }
  return getAssetsByProject(projectId)
    .filter((asset) => {
      if (asset.file_type !== 'image') return false;
      const metadata = asset.metadata
        ? parseJson<Record<string, unknown>>(asset.metadata, {})
        : {};
      return isCharacterMetadata(metadata);
    })
    .map(serializeAsset);
}

export async function saveUploadedCharacter(options: {
  projectId: string;
  originalFilename: string;
  mimeType: string;
  tempPath: string;
}): Promise<ReturnType<typeof serializeAsset>> {
  assertUuid(options.projectId, 'projectId');
  const project = getProjectById(options.projectId);
  if (!project) {
    throw new AppError(404, 'Project not found', { code: 'PROJECT_NOT_FOUND' });
  }

  const bytes = await readFile(options.tempPath);
  let validated;
  try {
    validated = validateImageBytes(bytes, { maxBytes: env.IMAGE_MAX_FILE_BYTES });
  } catch {
    throw new AppError(400, 'Upload a PNG, JPEG, or WebP character image', {
      code: 'INVALID_CHARACTER_UPLOAD',
    });
  }

  const ext = validated.format === 'jpeg' ? 'jpg' : validated.format;
  const filename = `${uuidv4()}.${ext}`;
  const relativeDir = path.posix.join(options.projectId, 'characters');
  const destDir = path.join(storageRoot(), options.projectId, 'characters');
  await mkdir(destDir, { recursive: true });
  const destAbs = path.join(destDir, filename);
  try {
    await rename(options.tempPath, destAbs);
  } catch {
    await writeFile(destAbs, bytes);
    await rm(options.tempPath, { force: true }).catch(() => undefined);
  }

  return assetService.create({
    projectId: options.projectId,
    jobId: null,
    filename,
    originalFilename: options.originalFilename,
    filePath: path.posix.join(relativeDir, filename),
    fileType: 'image',
    mimeType: validated.mimeType,
    fileSize: validated.fileSize,
    metadata: {
      role: 'character_reference',
      assetRole: 'character_reference',
      format: validated.format,
      isMockFixture: false,
      provider: 'upload',
    },
  });
}
