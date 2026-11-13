import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../../../config/env.js';
import { storageRoot } from '../../../storage/paths.js';
import { FfmpegError } from '../errors/ffmpeg.error.js';
import { assertSafeUuid } from '../validation/input-validation.js';

export function finalAssetsDir(projectId: string, jobId: string): string {
  assertSafeUuid(projectId, 'projectId');
  assertSafeUuid(jobId, 'jobId');
  return path.join(storageRoot(), projectId, jobId, 'final');
}

export function assemblyWorkDir(projectId: string, jobId: string): string {
  assertSafeUuid(projectId, 'projectId');
  assertSafeUuid(jobId, 'jobId');
  return path.join(storageRoot(), projectId, jobId, 'tmp', `assembly-${uuidv4()}`);
}

export function buildUniqueFinalFilename(): string {
  return `final-${uuidv4()}.mp4`;
}

export async function ensureFinalAssetsDir(projectId: string, jobId: string): Promise<string> {
  const dir = finalAssetsDir(projectId, jobId);
  await mkdir(dir, { recursive: true });
  return dir;
}

export async function ensureAssemblyWorkDir(projectId: string, jobId: string): Promise<string> {
  const dir = assemblyWorkDir(projectId, jobId);
  await mkdir(dir, { recursive: true });
  return dir;
}

export function toStorageRelativePath(absolutePath: string): string {
  return path.relative(path.resolve(env.STORAGE_DIR), path.resolve(absolutePath));
}

export async function cleanupDir(dir: string): Promise<void> {
  try {
    await rm(dir, { recursive: true, force: true });
  } catch (error) {
    throw new FfmpegError('STORAGE', 'Failed to clean up assembly temp directory', {
      retryable: false,
      cause: error,
      details: { dir },
    });
  }
}

export function resolveFinalWritePath(projectId: string, jobId: string, filename: string): string {
  const dir = finalAssetsDir(projectId, jobId);
  const safeName = path.basename(filename);
  if (safeName !== filename || safeName.includes('..') || path.isAbsolute(safeName)) {
    throw new FfmpegError('STORAGE', 'Invalid final video filename', {
      retryable: false,
      details: { filename },
    });
  }
  const absolutePath = path.join(dir, safeName);
  const resolved = path.resolve(absolutePath);
  const resolvedDir = path.resolve(dir);
  if (!resolved.startsWith(resolvedDir + path.sep) && resolved !== resolvedDir) {
    throw new FfmpegError('STORAGE', 'Path traversal blocked for final write', {
      retryable: false,
    });
  }
  return resolved;
}
