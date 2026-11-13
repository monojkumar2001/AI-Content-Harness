import { unlink } from 'node:fs/promises';
import { access, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../../../config/env.js';
import { storageRoot } from '../../../storage/paths.js';
import { VideoProviderError } from '../errors/video-provider.error.js';
import type { VideoFormat } from '../types/video.types.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function assertSafeId(value: string, label: string): void {
  if (!UUID_RE.test(value)) {
    throw new VideoProviderError('STORAGE', `Invalid ${label} for video storage path`, {
      retryable: false,
      details: { [label]: value },
    });
  }
}

export function videoAssetsDir(projectId: string, jobId: string): string {
  assertSafeId(projectId, 'projectId');
  assertSafeId(jobId, 'jobId');
  return path.join(storageRoot(), projectId, jobId, 'videos');
}

export function buildUniqueVideoFilename(
  sceneNumber: number,
  format: VideoFormat,
): string {
  const safeScene = Math.max(1, Math.floor(sceneNumber));
  return `scene-${safeScene}-${uuidv4()}.${format}`;
}

export async function ensureVideoAssetsDir(projectId: string, jobId: string): Promise<string> {
  const dir = videoAssetsDir(projectId, jobId);
  await mkdir(dir, { recursive: true });
  return dir;
}

export async function writeVideoAssetFile(options: {
  projectId: string;
  jobId: string;
  filename: string;
  bytes: Buffer;
}): Promise<{ absolutePath: string; relativePath: string; filename: string }> {
  const dir = await ensureVideoAssetsDir(options.projectId, options.jobId);
  const safeName = path.basename(options.filename);
  if (safeName !== options.filename || safeName.includes('..') || path.isAbsolute(safeName)) {
    throw new VideoProviderError('STORAGE', 'Invalid video filename', {
      retryable: false,
      details: { filename: options.filename },
    });
  }

  const absolutePath = path.join(dir, safeName);
  const resolved = path.resolve(absolutePath);
  const resolvedDir = path.resolve(dir);
  if (!resolved.startsWith(resolvedDir + path.sep) && resolved !== resolvedDir) {
    throw new VideoProviderError('STORAGE', 'Path traversal blocked for video write', {
      retryable: false,
    });
  }

  try {
    await access(absolutePath);
    throw new VideoProviderError('STORAGE', `Refusing to overwrite existing video: ${safeName}`, {
      retryable: false,
      details: { absolutePath },
    });
  } catch (error) {
    if (error instanceof VideoProviderError) {
      throw error;
    }
  }

  const tempPath = `${absolutePath}.partial`;
  try {
    await writeFile(tempPath, options.bytes, { flag: 'wx' });
    // Exclusive final path — never overwrite.
    await writeFile(absolutePath, options.bytes, { flag: 'wx' });
    await unlink(tempPath).catch(() => undefined);
  } catch (error) {
    await unlink(tempPath).catch(() => undefined);
    const err = error as NodeJS.ErrnoException;
    if (err.code === 'EEXIST') {
      throw new VideoProviderError('STORAGE', `Refusing to overwrite existing video: ${safeName}`, {
        retryable: false,
        details: { absolutePath },
      });
    }
    throw new VideoProviderError('STORAGE', 'Failed to write video asset', {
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
    throw new VideoProviderError('STORAGE', 'Asset path escapes storage root', {
      retryable: false,
    });
  }
  return resolved;
}
