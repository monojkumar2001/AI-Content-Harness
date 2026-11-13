export type VideoErrorCode =
  | 'AUTH'
  | 'RATE_LIMIT'
  | 'TIMEOUT'
  | 'NETWORK'
  | 'INVALID_RESPONSE'
  | 'INVALID_VIDEO'
  | 'INVALID_SOURCE_IMAGE'
  | 'PROVIDER_UNAVAILABLE'
  | 'CONFIG'
  | 'STORAGE'
  | 'CANCELLED'
  | 'UNKNOWN';

export class VideoProviderError extends Error {
  readonly code: VideoErrorCode;
  readonly retryable: boolean;
  readonly provider: string | undefined;
  readonly details: unknown;

  constructor(
    code: VideoErrorCode,
    message: string,
    options?: {
      retryable?: boolean;
      provider?: string;
      details?: unknown;
      cause?: unknown;
    },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'VideoProviderError';
    this.code = code;
    this.retryable = options?.retryable ?? false;
    this.provider = options?.provider;
    this.details = options?.details ?? null;
  }
}

export function isRetryableVideoError(error: unknown): boolean {
  if (error instanceof VideoProviderError) {
    return (
      error.retryable &&
      error.code !== 'AUTH' &&
      error.code !== 'CONFIG' &&
      error.code !== 'CANCELLED'
    );
  }
  return false;
}
