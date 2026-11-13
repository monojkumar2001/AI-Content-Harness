import { execa } from 'execa';
import { env } from '../../../config/env.js';
import { FfmpegError } from '../errors/ffmpeg.error.js';
import type { FfmpegRunResult, FfmpegRunner } from '../types/ffmpeg.types.js';

function resolveBinary(binary: 'ffmpeg' | 'ffprobe'): string {
  if (binary === 'ffmpeg') {
    return env.FFMPEG_PATH || 'ffmpeg';
  }
  return env.FFPROBE_PATH || 'ffprobe';
}

export class ExecaFfmpegRunner implements FfmpegRunner {
  async run(
    binary: 'ffmpeg' | 'ffprobe',
    args: string[],
    options?: { timeoutMs?: number; signal?: AbortSignal; cwd?: string },
  ): Promise<FfmpegRunResult> {
    // Never pass unsanitized user strings as shell; use argv array only.
    const file = resolveBinary(binary);
    const timeoutMs = options?.timeoutMs ?? env.FFMPEG_TIMEOUT_MS;

    if (options?.signal?.aborted) {
      throw new FfmpegError('CANCELLED', 'FFmpeg process cancelled before start', {
        retryable: false,
      });
    }

    try {
      const result = await execa(file, args, {
        timeout: timeoutMs,
        killSignal: 'SIGKILL',
        reject: false,
        ...(options?.cwd ? { cwd: options.cwd } : {}),
        ...(options?.signal ? { cancelSignal: options.signal } : {}),
        // Explicitly avoid shell interpolation.
        shell: false,
        windowsHide: true,
        maxBuffer: 8 * 1024 * 1024,
      });

      if (options?.signal?.aborted) {
        throw new FfmpegError('CANCELLED', 'FFmpeg process cancelled', {
          retryable: false,
          details: { stderrTail: result.stderr?.slice(-2000) },
        });
      }

      if (result.timedOut) {
        throw new FfmpegError('TIMEOUT', `FFmpeg timed out after ${timeoutMs}ms`, {
          retryable: true,
          details: { stderrTail: result.stderr?.slice(-2000) },
        });
      }

      if (result.exitCode !== 0) {
        throw new FfmpegError('PROCESS_FAILED', `${binary} exited with code ${result.exitCode}`, {
          retryable: true,
          details: {
            exitCode: result.exitCode,
            stderrTail: result.stderr?.slice(-4000),
          },
        });
      }

      return {
        exitCode: result.exitCode ?? 0,
        stdout: result.stdout ?? '',
        stderr: result.stderr ?? '',
      };
    } catch (error) {
      if (error instanceof FfmpegError) {
        throw error;
      }
      const err = error as NodeJS.ErrnoException & { timedOut?: boolean; isCanceled?: boolean };
      if (err.isCanceled || options?.signal?.aborted) {
        throw new FfmpegError('CANCELLED', 'FFmpeg process cancelled', {
          retryable: false,
          cause: error,
        });
      }
      if (err.timedOut) {
        throw new FfmpegError('TIMEOUT', `FFmpeg timed out after ${timeoutMs}ms`, {
          retryable: true,
          cause: error,
        });
      }
      if (err.code === 'ENOENT') {
        throw new FfmpegError('NOT_AVAILABLE', `${binary} executable not found`, {
          retryable: false,
          cause: error,
        });
      }
      throw new FfmpegError('UNKNOWN', `${binary} failed to run`, {
        retryable: true,
        cause: error,
      });
    }
  }
}

let activeRunner: FfmpegRunner = new ExecaFfmpegRunner();

export function getFfmpegRunner(): FfmpegRunner {
  return activeRunner;
}

/** Test helper — inject a mockable runner. */
export function setFfmpegRunnerForTests(runner: FfmpegRunner): void {
  activeRunner = runner;
}

export function resetFfmpegRunnerForTests(): void {
  activeRunner = new ExecaFfmpegRunner();
}
