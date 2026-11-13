import { access } from 'node:fs/promises';
import path from 'node:path';
import { FfmpegError } from '../errors/ffmpeg.error.js';
import type { AssemblyClipInput } from '../types/ffmpeg.types.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function assertSafeUuid(value: string, label: string): void {
  if (!UUID_RE.test(value)) {
    throw new FfmpegError('INVALID_INPUT', `Invalid ${label}`, {
      retryable: false,
      details: { [label]: value },
    });
  }
}

export function assertPathInsideRoot(absolutePath: string, root: string): string {
  const resolved = path.resolve(absolutePath);
  const resolvedRoot = path.resolve(root);
  if (!resolved.startsWith(resolvedRoot + path.sep) && resolved !== resolvedRoot) {
    throw new FfmpegError('INVALID_INPUT', 'Path traversal blocked for assembly input', {
      retryable: false,
      details: { path: absolutePath },
    });
  }
  return resolved;
}

export function sortAndValidateSceneOrder(clips: AssemblyClipInput[]): AssemblyClipInput[] {
  if (clips.length === 0) {
    throw new FfmpegError('INVALID_INPUT', 'No scene videos provided for assembly', {
      retryable: false,
    });
  }

  const numbers = clips.map((c) => c.sceneNumber);
  const unique = new Set(numbers);
  if (unique.size !== numbers.length) {
    throw new FfmpegError('INVALID_INPUT', 'Duplicate scene numbers in assembly inputs', {
      retryable: false,
      details: { sceneNumbers: numbers },
    });
  }

  const sorted = [...clips].sort((a, b) => a.sceneNumber - b.sceneNumber);
  for (const [index, clip] of sorted.entries()) {
    if (clip.sceneNumber !== index + 1) {
      throw new FfmpegError(
        'INVALID_INPUT',
        `Invalid scene ordering: expected scene ${index + 1}, got ${clip.sceneNumber}`,
        { retryable: false, details: { sceneNumbers: sorted.map((c) => c.sceneNumber) } },
      );
    }
  }
  return sorted;
}

export function rejectMockFixtures(clips: AssemblyClipInput[]): void {
  const mocks = clips.filter((c) => c.isMockFixture);
  if (mocks.length > 0) {
    throw new FfmpegError(
      'INVALID_INPUT',
      'Cannot assemble mock video fixtures (isMockFixture=true)',
      {
        retryable: false,
        details: {
          mockAssetIds: mocks.map((m) => m.assetId),
          sceneNumbers: mocks.map((m) => m.sceneNumber),
        },
      },
    );
  }
}

export async function assertReadableVideoFiles(
  clips: AssemblyClipInput[],
  storageRootPath: string,
): Promise<void> {
  for (const clip of clips) {
    const resolved = assertPathInsideRoot(clip.absolutePath, storageRootPath);
    try {
      await access(resolved);
    } catch {
      throw new FfmpegError(
        'INVALID_INPUT',
        `Missing scene video file for scene ${clip.sceneNumber}`,
        { retryable: false, details: { assetId: clip.assetId } },
      );
    }
    const ext = path.extname(resolved).toLowerCase();
    if (ext !== '.mp4') {
      throw new FfmpegError(
        'INVALID_INPUT',
        `Unsupported video format for scene ${clip.sceneNumber}: ${ext || '(none)'}`,
        { retryable: false, details: { assetId: clip.assetId } },
      );
    }
  }
}
