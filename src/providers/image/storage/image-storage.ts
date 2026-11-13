import { constants as fsConstants } from 'node:fs';
import { access, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../../../config/env.js';
import { storageRoot } from '../../../storage/paths.js';
import { ImageProviderError } from '../errors/image-provider.error.js';
import type { ImageFormat } from '../types/image.types.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function assertSafeId(value: string, label: string): void {
  if (!UUID_RE.test(value)) {
    throw new ImageProviderError('STORAGE', `Invalid ${label} for image storage path`, {
      retryable: false,
      details: { [label]: value },
    });
  }
}

export function imageAssetsDir(projectId: string, jobId: string): string {
  assertSafeId(projectId, 'projectId');
  assertSafeId(jobId, 'jobId');
  return path.join(storageRoot(), projectId, jobId, 'images');
}

export function buildUniqueImageFilename(
  sceneNumber: number,
  format: ImageFormat,
): string {
  const safeScene = Math.max(1, Math.floor(sceneNumber));
  return `scene-${safeScene}-${uuidv4()}.${format === 'jpeg' ? 'jpg' : format}`;
}

export async function ensureImageAssetsDir(projectId: string, jobId: string): Promise<string> {
  const dir = imageAssetsDir(projectId, jobId);
  await mkdir(dir, { recursive: true });
  return dir;
}

/**
 * Write image bytes to STORAGE_DIR/{projectId}/{jobId}/images/{filename}.
 * Never overwrites an existing file. Prevents path traversal via basename + UUID IDs.
 */
export async function writeImageAssetFile(options: {
  projectId: string;
  jobId: string;
  filename: string;
  bytes: Buffer;
}): Promise<{ absolutePath: string; relativePath: string; filename: string }> {
  const dir = await ensureImageAssetsDir(options.projectId, options.jobId);
  const safeName = path.basename(options.filename);
  if (safeName !== options.filename || safeName.includes('..') || path.isAbsolute(safeName)) {
    throw new ImageProviderError('STORAGE', 'Invalid image filename', {
      retryable: false,
      details: { filename: options.filename },
    });
  }

  const absolutePath = path.join(dir, safeName);
  const resolved = path.resolve(absolutePath);
  const resolvedDir = path.resolve(dir);
  if (!resolved.startsWith(resolvedDir + path.sep) && resolved !== resolvedDir) {
    throw new ImageProviderError('STORAGE', 'Path traversal blocked for image write', {
      retryable: false,
    });
  }

  try {
    await access(absolutePath);
    throw new ImageProviderError('STORAGE', `Refusing to overwrite existing image: ${safeName}`, {
      retryable: false,
      details: { absolutePath },
    });
  } catch (error) {
    if (error instanceof ImageProviderError) {
      throw error;
    }
    // ENOENT expected — file does not exist yet.
  }

  try {
    // Exclusive create via flag where supported; double-check race with EEXIST.
    await writeFile(absolutePath, options.bytes, { flag: 'wx' });
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code === 'EEXIST') {
      throw new ImageProviderError('STORAGE', `Refusing to overwrite existing image: ${safeName}`, {
        retryable: false,
        details: { absolutePath },
      });
    }
    throw new ImageProviderError('STORAGE', 'Failed to write image asset', {
      retryable: true,
      cause: error,
    });
  }

  const relativePath = path.relative(path.resolve(env.STORAGE_DIR), absolutePath);
  return { absolutePath, relativePath, filename: safeName };
}

export async function assertPathInsideStorage(absolutePath: string): Promise<string> {
  const resolved = path.resolve(absolutePath);
  const root = path.resolve(storageRoot());
  if (!resolved.startsWith(root + path.sep) && resolved !== root) {
    throw new ImageProviderError('STORAGE', 'Asset path escapes storage root', {
      retryable: false,
    });
  }
  return resolved;
}

export { fsConstants };
