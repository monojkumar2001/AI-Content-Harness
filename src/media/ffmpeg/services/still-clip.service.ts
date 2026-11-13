import { env } from '../../../config/env.js';
import { FfmpegError } from '../errors/ffmpeg.error.js';
import { getFfmpegRunner } from '../utils/process-runner.js';
import { detectFfmpegAvailability } from './ffmpeg-availability.service.js';

export async function generateStillImageClip(options: {
  inputPath: string;
  outputPath: string;
  width: number;
  height: number;
  durationSeconds: number;
  fps?: number;
  signal?: AbortSignal;
}): Promise<void> {
  const availability = await detectFfmpegAvailability();
  if (!availability.ready) {
    throw new FfmpegError('NOT_AVAILABLE', 'FFmpeg is not available to generate still clips', {
      retryable: false,
    });
  }

  const fps = options.fps ?? env.VIDEO_ASSEMBLY_DEFAULT_FPS;
  const duration = Math.min(30, Math.max(1, options.durationSeconds));
  const runner = getFfmpegRunner();
  await runner.run(
    'ffmpeg',
    [
      '-y',
      '-loop',
      '1',
      '-i',
      options.inputPath,
      '-t',
      String(duration),
      '-vf',
      `scale=${options.width}:${options.height}:force_original_aspect_ratio=increase,crop=${options.width}:${options.height},setsar=1,fps=${fps},format=yuv420p`,
      '-an',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      options.outputPath,
    ],
    {
      timeoutMs: Math.min(120_000, env.FFMPEG_TIMEOUT_MS),
      ...(options.signal ? { signal: options.signal } : {}),
    },
  );
}
