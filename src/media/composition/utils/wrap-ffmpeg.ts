import { FfmpegError } from '../../ffmpeg/errors/ffmpeg.error.js';
import { CompositionError, type CompositionErrorCode } from '../errors/composition.error.js';

export function mapFfmpegToComposition(
  error: FfmpegError,
  fallbackCode: CompositionErrorCode = 'RENDER_FAILED',
): CompositionError {
  const code: CompositionErrorCode =
    error.code === 'CANCELLED'
      ? 'CANCELLED'
      : error.code === 'TIMEOUT'
        ? 'TIMEOUT'
        : error.code === 'NOT_AVAILABLE'
          ? 'NOT_AVAILABLE'
          : fallbackCode;

  const options: {
    retryable: boolean;
    cause: FfmpegError;
    details?: Record<string, unknown>;
  } = {
    retryable: error.retryable,
    cause: error,
  };
  if (error.details && typeof error.details === 'object') {
    options.details = error.details as Record<string, unknown>;
  }
  return new CompositionError(code, error.message, options);
}

export function wrapFfmpegError(error: unknown, fallbackMessage: string): never {
  if (error instanceof CompositionError) throw error;
  if (error instanceof FfmpegError) throw mapFfmpegToComposition(error);
  throw new CompositionError('UNKNOWN', fallbackMessage, {
    retryable: true,
    cause: error,
  });
}
