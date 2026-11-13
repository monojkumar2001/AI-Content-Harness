import type { FfmpegBinaryStatus } from '../types/ffmpeg.types.js';
import { getFfmpegRunner } from '../utils/process-runner.js';

let cached: FfmpegBinaryStatus | null = null;

export async function detectFfmpegAvailability(options?: {
  forceRefresh?: boolean;
}): Promise<FfmpegBinaryStatus> {
  if (cached && !options?.forceRefresh) {
    return cached;
  }

  const runner = getFfmpegRunner();
  let ffmpegAvailable = false;
  let ffprobeAvailable = false;

  try {
    await runner.run('ffmpeg', ['-version'], { timeoutMs: 10_000 });
    ffmpegAvailable = true;
  } catch {
    ffmpegAvailable = false;
  }

  try {
    await runner.run('ffprobe', ['-version'], { timeoutMs: 10_000 });
    ffprobeAvailable = true;
  } catch {
    ffprobeAvailable = false;
  }

  cached = {
    ffmpegAvailable,
    ffprobeAvailable,
    ready: ffmpegAvailable && ffprobeAvailable,
  };
  return cached;
}

export function getCachedFfmpegAvailability(): FfmpegBinaryStatus | null {
  return cached;
}

export function resetFfmpegAvailabilityCacheForTests(): void {
  cached = null;
}

/** Public-safe status — never includes executable paths. */
export async function getFfmpegPublicStatus(): Promise<{
  ready: boolean;
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
}> {
  const status = await detectFfmpegAvailability();
  return {
    ready: status.ready,
    ffmpegAvailable: status.ffmpegAvailable,
    ffprobeAvailable: status.ffprobeAvailable,
  };
}
