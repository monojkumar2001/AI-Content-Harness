import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../../../config/env.js';
import { storageRoot } from '../../../storage/paths.js';
import { CompositionError } from '../errors/composition.error.js';

function assertSafeUuid(value: string, label: string): void {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new CompositionError('STORAGE', `Invalid ${label}`, { retryable: false });
  }
}

export function renderedAssetsDir(projectId: string, jobId: string): string {
  assertSafeUuid(projectId, 'projectId');
  assertSafeUuid(jobId, 'jobId');
  return path.join(storageRoot(), projectId, jobId, 'rendered');
}

export function compositionWorkDir(projectId: string, jobId: string): string {
  assertSafeUuid(projectId, 'projectId');
  assertSafeUuid(jobId, 'jobId');
  return path.join(storageRoot(), projectId, jobId, 'tmp', `composition-${uuidv4()}`);
}

export function buildUniqueRenderedFilename(): string {
  return `rendered-${uuidv4()}.mp4`;
}

export async function ensureRenderedAssetsDir(projectId: string, jobId: string): Promise<string> {
  const dir = renderedAssetsDir(projectId, jobId);
  await mkdir(dir, { recursive: true });
  return dir;
}

export async function ensureCompositionWorkDir(projectId: string, jobId: string): Promise<string> {
  const dir = compositionWorkDir(projectId, jobId);
  await mkdir(dir, { recursive: true });
  return dir;
}

export function toStorageRelativePath(absolutePath: string): string {
  return path.relative(path.resolve(env.STORAGE_DIR), path.resolve(absolutePath));
}

export async function cleanupCompositionDir(dir: string): Promise<void> {
  try {
    await rm(dir, { recursive: true, force: true });
  } catch (error) {
    throw new CompositionError('STORAGE', 'Failed to clean up composition temp directory', {
      retryable: false,
      cause: error,
      details: { dir },
    });
  }
}

export function resolveRenderedWritePath(
  projectId: string,
  jobId: string,
  filename: string,
): string {
  const dir = renderedAssetsDir(projectId, jobId);
  const safeName = path.basename(filename);
  if (safeName !== filename || safeName.includes('..') || path.isAbsolute(safeName)) {
    throw new CompositionError('STORAGE', 'Invalid rendered video filename', {
      retryable: false,
      details: { filename },
    });
  }
  const absolutePath = path.join(dir, safeName);
  const resolved = path.resolve(absolutePath);
  const resolvedDir = path.resolve(dir);
  if (!resolved.startsWith(resolvedDir + path.sep) && resolved !== resolvedDir) {
    throw new CompositionError('STORAGE', 'Path traversal blocked for rendered write', {
      retryable: false,
    });
  }
  return resolved;
}
