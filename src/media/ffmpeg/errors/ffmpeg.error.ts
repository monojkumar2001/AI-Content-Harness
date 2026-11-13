export type FfmpegErrorCode =
  | 'NOT_AVAILABLE'
  | 'TIMEOUT'
  | 'PROCESS_FAILED'
  | 'CANCELLED'
  | 'INVALID_INPUT'
  | 'INVALID_OUTPUT'
  | 'CONFIG'
  | 'STORAGE'
  | 'DISK'
  | 'UNKNOWN';

export class FfmpegError extends Error {
  readonly code: FfmpegErrorCode;
  readonly retryable: boolean;
  readonly details: unknown;

  constructor(
    code: FfmpegErrorCode,
    message: string,
    options?: {
      retryable?: boolean;
      details?: unknown;
      cause?: unknown;
    },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'FfmpegError';
    this.code = code;
    this.retryable = options?.retryable ?? false;
    this.details = options?.details ?? null;
  }
}

export function isRetryableFfmpegError(error: unknown): boolean {
  if (error instanceof FfmpegError) {
    return (
      error.retryable &&
      error.code !== 'CONFIG' &&
      error.code !== 'NOT_AVAILABLE' &&
      error.code !== 'CANCELLED' &&
      error.code !== 'INVALID_INPUT'
    );
  }
  return false;
}
