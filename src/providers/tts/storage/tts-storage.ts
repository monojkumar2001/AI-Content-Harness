import { access, mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../../../config/env.js';
import { storageRoot } from '../../../storage/paths.js';
import { TtsProviderError } from '../errors/tts-provider.error.js';
import type { TtsAudioFormat } from '../types/tts.types.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function assertSafeId(value: string, label: string): void {
  if (!UUID_RE.test(value)) {
    throw new TtsProviderError('STORAGE', `Invalid ${label} for audio storage path`, {
      retryable: false,
      details: { [label]: value },
    });
  }
}

export function voiceoverAssetsDir(projectId: string, jobId: string): string {
  assertSafeId(projectId, 'projectId');
  assertSafeId(jobId, 'jobId');
  return path.join(storageRoot(), projectId, jobId, 'audio', 'voiceovers');
}

export function musicAssetsDir(projectId: string, jobId: string): string {
  assertSafeId(projectId, 'projectId');
  assertSafeId(jobId, 'jobId');
  return path.join(storageRoot(), projectId, jobId, 'audio', 'music');
}

export function subtitleAssetsDir(projectId: string, jobId: string): string {
  assertSafeId(projectId, 'projectId');
  assertSafeId(jobId, 'jobId');
  return path.join(storageRoot(), projectId, jobId, 'subtitles');
}

export function buildUniqueVoiceoverFilename(
  sceneNumber: number,
  format: TtsAudioFormat,
): string {
  const ext = format === 'mp3' ? 'mp3' : format;
  return `scene-${Math.max(1, Math.floor(sceneNumber))}-${uuidv4()}.${ext}`;
}

async function writeExclusiveAssetFile(options: {
  dir: string;
  filename: string;
  bytes: Buffer;
}): Promise<{ absolutePath: string; relativePath: string; filename: string }> {
  await mkdir(options.dir, { recursive: true });
  const safeName = path.basename(options.filename);
  if (safeName !== options.filename || safeName.includes('..') || path.isAbsolute(safeName)) {
    throw new TtsProviderError('STORAGE', 'Invalid audio/subtitle filename', {
      retryable: false,
    });
  }
  const absolutePath = path.join(options.dir, safeName);
  const resolved = path.resolve(absolutePath);
  const resolvedDir = path.resolve(options.dir);
  if (!resolved.startsWith(resolvedDir + path.sep) && resolved !== resolvedDir) {
    throw new TtsProviderError('STORAGE', 'Path traversal blocked', { retryable: false });
  }

  try {
    await access(absolutePath);
    throw new TtsProviderError('STORAGE', `Refusing to overwrite existing file: ${safeName}`, {
      retryable: false,
    });
  } catch (error) {
    if (error instanceof TtsProviderError) throw error;
  }

  const tempPath = `${absolutePath}.partial`;
  try {
    await writeFile(tempPath, options.bytes, { flag: 'wx' });
    await writeFile(absolutePath, options.bytes, { flag: 'wx' });
    await unlink(tempPath).catch(() => undefined);
  } catch (error) {
    await unlink(tempPath).catch(() => undefined);
    const err = error as NodeJS.ErrnoException;
    if (err.code === 'EEXIST') {
      throw new TtsProviderError('STORAGE', `Refusing to overwrite existing file: ${safeName}`, {
        retryable: false,
      });
    }
    throw new TtsProviderError('STORAGE', 'Failed to write media asset', {
      retryable: true,
      cause: error,
    });
  }

  return {
    absolutePath,
    relativePath: path.relative(path.resolve(env.STORAGE_DIR), absolutePath),
    filename: safeName,
  };
}

export async function writeVoiceoverAssetFile(options: {
  projectId: string;
  jobId: string;
  filename: string;
  bytes: Buffer;
}) {
  return writeExclusiveAssetFile({
    dir: voiceoverAssetsDir(options.projectId, options.jobId),
    filename: options.filename,
    bytes: options.bytes,
  });
}

export async function writeMusicAssetFile(options: {
  projectId: string;
  jobId: string;
  filename: string;
  bytes: Buffer;
}) {
  return writeExclusiveAssetFile({
    dir: musicAssetsDir(options.projectId, options.jobId),
    filename: options.filename,
    bytes: options.bytes,
  });
}

export async function writeSubtitleAssetFile(options: {
  projectId: string;
  jobId: string;
  filename: string;
  contents: string;
}) {
  return writeExclusiveAssetFile({
    dir: subtitleAssetsDir(options.projectId, options.jobId),
    filename: options.filename,
    bytes: Buffer.from(options.contents, 'utf8'),
  });
}
