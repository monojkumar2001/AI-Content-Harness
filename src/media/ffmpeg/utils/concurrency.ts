import { env } from '../../../config/env.js';
import { FfmpegError } from '../errors/ffmpeg.error.js';

let activeJobs = 0;
const waiters: Array<() => void> = [];

export async function withFfmpegSlot<T>(fn: () => Promise<T>): Promise<T> {
  const max = Math.max(1, env.FFMPEG_MAX_CONCURRENT_JOBS);
  if (activeJobs >= max) {
    await new Promise<void>((resolve) => {
      waiters.push(resolve);
    });
  }
  activeJobs += 1;
  try {
    return await fn();
  } finally {
    activeJobs -= 1;
    const next = waiters.shift();
    next?.();
  }
}

export function getActiveFfmpegJobs(): number {
  return activeJobs;
}

export function resetFfmpegConcurrencyForTests(): void {
  activeJobs = 0;
  waiters.length = 0;
}

export function assertDiskSpaceError(error: unknown): never {
  const message = error instanceof Error ? error.message : String(error);
  const lower = message.toLowerCase();
  if (
    lower.includes('enospc') ||
    lower.includes('no space') ||
    lower.includes('disk full') ||
    lower.includes('not enough space')
  ) {
    throw new FfmpegError('DISK', 'Insufficient disk space for video assembly', {
      retryable: false,
      cause: error,
    });
  }
  throw error;
}
