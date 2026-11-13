import { env } from '../../../config/env.js';
import { FfmpegError } from '../errors/ffmpeg.error.js';
import { buildColorClipArgs } from '../utils/command-builder.js';
import { getFfmpegRunner } from '../utils/process-runner.js';
import { detectFfmpegAvailability } from './ffmpeg-availability.service.js';

/**
 * Generate a tiny solid-color H.264 MP4 for local/mock pipeline continuity.
 * Not an AI-generated clip — used when FFmpeg is available.
 */
export async function generateSolidColorClip(options: {
  outputPath: string;
  width: number;
  height: number;
  durationSeconds: number;
  fps?: number;
  color?: string;
  signal?: AbortSignal;
}): Promise<void> {
  const availability = await detectFfmpegAvailability();
  if (!availability.ready) {
    throw new FfmpegError('NOT_AVAILABLE', 'FFmpeg is not available to generate color clips', {
      retryable: false,
    });
  }

  const runner = getFfmpegRunner();
  const colorArgs: {
    outputPath: string;
    width: number;
    height: number;
    durationSeconds: number;
    fps: number;
    color?: string;
  } = {
    outputPath: options.outputPath,
    width: options.width,
    height: options.height,
    durationSeconds: options.durationSeconds,
    fps: options.fps ?? env.VIDEO_ASSEMBLY_DEFAULT_FPS,
  };
  if (options.color !== undefined) {
    colorArgs.color = options.color;
  }

  await runner.run('ffmpeg', buildColorClipArgs(colorArgs), {
    timeoutMs: Math.min(60_000, env.FFMPEG_TIMEOUT_MS),
    ...(options.signal ? { signal: options.signal } : {}),
  });
}
