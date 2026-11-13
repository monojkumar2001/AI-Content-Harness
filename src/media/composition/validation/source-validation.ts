import { access, constants } from 'node:fs/promises';
import path from 'node:path';
import { env } from '../../../config/env.js';
import { FfmpegError } from '../../ffmpeg/errors/ffmpeg.error.js';
import { assertPathInsideRoot } from '../../ffmpeg/validation/input-validation.js';
import { CompositionError } from '../errors/composition.error.js';
import type { VoiceoverSegmentRef } from '../types/composition.types.js';

export async function assertReadableMediaFile(
  absolutePath: string,
  label: string,
): Promise<void> {
  try {
    assertPathInsideRoot(absolutePath, path.resolve(env.STORAGE_DIR));
  } catch (error) {
    if (error instanceof FfmpegError) {
      throw new CompositionError('INVALID_INPUT', `${label} path is outside storage root`, {
        retryable: false,
        cause: error,
      });
    }
    throw error;
  }
  try {
    await access(absolutePath, constants.R_OK);
  } catch (error) {
    throw new CompositionError('MISSING_SOURCE', `${label} file is missing or unreadable`, {
      retryable: false,
      cause: error,
    });
  }
}

export function sortAndValidateVoiceoverSegments(
  segments: VoiceoverSegmentRef[],
): VoiceoverSegmentRef[] {
  if (segments.length === 0) {
    return [];
  }

  const sorted = [...segments].sort((a, b) => {
    if (a.sceneNumber !== b.sceneNumber) return a.sceneNumber - b.sceneNumber;
    return a.segmentIndex - b.segmentIndex;
  });

  const seen = new Set<string>();
  for (const seg of sorted) {
    if (!Number.isInteger(seg.sceneNumber) || seg.sceneNumber < 1) {
      throw new CompositionError('VOICEOVER_ORDER', 'Invalid voiceover scene number', {
        retryable: false,
        details: { assetId: seg.assetId, sceneNumber: seg.sceneNumber },
      });
    }
    if (!Number.isInteger(seg.segmentIndex) || seg.segmentIndex < 0) {
      throw new CompositionError('VOICEOVER_ORDER', 'Invalid voiceover segment index', {
        retryable: false,
        details: { assetId: seg.assetId, segmentIndex: seg.segmentIndex },
      });
    }
    const key = `${seg.sceneNumber}:${seg.segmentIndex}`;
    if (seen.has(key)) {
      throw new CompositionError(
        'VOICEOVER_ORDER',
        `Duplicate voiceover segment ordering for scene ${seg.sceneNumber} index ${seg.segmentIndex}`,
        { retryable: false, details: { assetId: seg.assetId } },
      );
    }
    seen.add(key);
  }

  // Per-scene indices must be contiguous from 0.
  const byScene = new Map<number, number[]>();
  for (const seg of sorted) {
    const list = byScene.get(seg.sceneNumber) ?? [];
    list.push(seg.segmentIndex);
    byScene.set(seg.sceneNumber, list);
  }
  for (const [sceneNumber, indices] of byScene) {
    for (let i = 0; i < indices.length; i += 1) {
      if (indices[i] !== i) {
        throw new CompositionError(
          'VOICEOVER_ORDER',
          `Missing voiceover segment for scene ${sceneNumber} at index ${i}`,
          { retryable: false, details: { sceneNumber, expectedIndex: i, found: indices } },
        );
      }
    }
  }

  return sorted;
}
