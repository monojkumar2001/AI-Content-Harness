import { env } from '../../../config/env.js';
import { getFfmpegRunner } from '../../ffmpeg/utils/process-runner.js';
import type { CompositionConfig } from '../types/composition.types.js';
import { wrapFfmpegError } from '../utils/wrap-ffmpeg.js';
import { buildBurnSubtitleVf } from './subtitle-rendering.service.js';

/**
 * Mux video + optional mixed audio + optional subtitle burn/embed into final MP4.
 * Uses argument arrays only; does not load media into RAM.
 */
export async function renderFinalMp4(options: {
  videoPath: string;
  audioPath: string | null;
  subtitlePath: string | null;
  subtitleFormat: 'srt' | 'vtt' | null;
  config: CompositionConfig;
  outputPath: string;
  signal?: AbortSignal;
}): Promise<void> {
  const runner = getFfmpegRunner();
  const { config } = options;
  const burn =
    config.subtitlesEnabled &&
    config.subtitleMode === 'burn' &&
    options.subtitlePath;
  const embed =
    config.subtitlesEnabled &&
    config.subtitleMode === 'embed' &&
    options.subtitlePath;

  const args: string[] = ['-y', '-i', options.videoPath];
  if (options.audioPath) {
    args.push('-i', options.audioPath);
  }
  if (embed) {
    args.push('-i', options.subtitlePath!);
  }

  if (burn) {
    args.push('-vf', buildBurnSubtitleVf(options.subtitlePath!, config));
  }

  // Map streams
  args.push('-map', '0:v:0');
  if (options.audioPath) {
    args.push('-map', '1:a:0');
  }
  if (embed) {
    const subInputIndex = options.audioPath ? 2 : 1;
    args.push('-map', `${subInputIndex}:0`);
  }

  args.push(
    '-c:v',
    config.videoCodec,
    '-preset',
    config.preset,
    '-crf',
    String(config.crf),
    '-pix_fmt',
    config.pixelFormat,
    '-r',
    String(config.targetFps),
  );

  if (options.audioPath) {
    args.push('-c:a', config.audioCodec, '-ar', String(config.audioSampleRate), '-ac', '2');
  } else {
    args.push('-an');
  }

  if (embed) {
    // mov_text is the selectable subtitle codec for MP4.
    args.push('-c:s', 'mov_text');
  }

  args.push('-movflags', '+faststart', '-shortest', options.outputPath);

  try {
    await runner.run('ffmpeg', args, {
      timeoutMs: env.FFMPEG_TIMEOUT_MS,
      ...(options.signal ? { signal: options.signal } : {}),
    });
  } catch (error) {
    wrapFfmpegError(error, 'Final render failed');
  }
}
