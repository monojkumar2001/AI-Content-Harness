import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { env } from '../../../config/env.js';
import { probeMedia } from '../../ffmpeg/services/ffprobe.service.js';
import { getFfmpegRunner } from '../../ffmpeg/utils/process-runner.js';
import { toConcatListEntry } from '../../ffmpeg/utils/command-builder.js';
import { CompositionError } from '../errors/composition.error.js';
import type { CompositionConfig, VoiceoverSegmentRef } from '../types/composition.types.js';
import { wrapFfmpegError } from '../utils/wrap-ffmpeg.js';
import {
  assertReadableMediaFile,
  sortAndValidateVoiceoverSegments,
} from '../validation/source-validation.js';

/**
 * Concatenate ordered voiceover segments into a single normalized AAC track.
 * Does not stretch speech. Gaps between segments are avoided (concat demuxer).
 */
export async function assembleVoiceoverTrack(options: {
  segments: VoiceoverSegmentRef[];
  config: CompositionConfig;
  workDir: string;
  videoDurationSeconds: number;
  signal?: AbortSignal;
}): Promise<{ trackPath: string; durationSeconds: number; assetIds: string[] } | null> {
  if (!options.config.voiceoverEnabled || options.segments.length === 0) {
    return null;
  }

  const ordered = sortAndValidateVoiceoverSegments(options.segments);
  for (const seg of ordered) {
    await assertReadableMediaFile(seg.absolutePath, `Voiceover segment ${seg.assetId}`);
  }

  const runner = getFfmpegRunner();
  const normalized: string[] = [];

  try {
    for (let i = 0; i < ordered.length; i += 1) {
      const seg = ordered[i]!;
      const out = path.join(options.workDir, `vo-norm-${seg.sceneNumber}-${seg.segmentIndex}.wav`);
      await runner.run(
        'ffmpeg',
        [
          '-y',
          '-i',
          seg.absolutePath,
          '-vn',
          '-ac',
          '1',
          '-ar',
          String(options.config.audioSampleRate),
          '-c:a',
          'pcm_s16le',
          out,
        ],
        {
          timeoutMs: env.FFMPEG_TIMEOUT_MS,
          ...(options.signal ? { signal: options.signal } : {}),
        },
      );
      normalized.push(out);
    }

    const listPath = path.join(options.workDir, 'voiceover-concat.txt');
    const listBody = normalized.map((p) => toConcatListEntry(p)).join('\n') + '\n';
    await writeFile(listPath, listBody, 'utf8');

    const trackPath = path.join(options.workDir, 'voiceover-track.wav');
    await runner.run(
      'ffmpeg',
      [
        '-y',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        listPath,
        '-c:a',
        'pcm_s16le',
        '-ar',
        String(options.config.audioSampleRate),
        '-ac',
        '1',
        trackPath,
      ],
      {
        timeoutMs: env.FFMPEG_TIMEOUT_MS,
        ...(options.signal ? { signal: options.signal } : {}),
      },
    );

    const probe = await probeMedia(trackPath, {
      ...(options.signal ? { signal: options.signal } : {}),
    });
    const durationSeconds = probe.durationSeconds;

    if (
      options.config.voiceoverSyncStrategy === 'chronological_strict' &&
      durationSeconds > options.videoDurationSeconds + 0.15
    ) {
      throw new CompositionError(
        'VOICEOVER_OVERFLOW',
        `Voiceover duration ${durationSeconds.toFixed(2)}s exceeds video duration ${options.videoDurationSeconds.toFixed(2)}s; speech would be cut off`,
        {
          retryable: false,
          details: {
            voiceoverDurationSeconds: durationSeconds,
            videoDurationSeconds: options.videoDurationSeconds,
            strategy: options.config.voiceoverSyncStrategy,
          },
        },
      );
    }

    return {
      trackPath,
      durationSeconds,
      assetIds: ordered.map((s) => s.assetId),
    };
  } catch (error) {
    wrapFfmpegError(error, 'Voiceover assembly failed');
  }
}
