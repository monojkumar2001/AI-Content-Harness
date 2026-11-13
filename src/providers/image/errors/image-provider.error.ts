export type ImageErrorCode =
  | 'AUTH'
  | 'RATE_LIMIT'
  | 'TIMEOUT'
  | 'NETWORK'
  | 'INVALID_RESPONSE'
  | 'INVALID_IMAGE'
  | 'PROVIDER_UNAVAILABLE'
  | 'CONFIG'
  | 'STORAGE'
  | 'UNKNOWN';

export class ImageProviderError extends Error {
  readonly code: ImageErrorCode;
  readonly retryable: boolean;
  readonly provider: string | undefined;
  readonly details: unknown;

  constructor(
    code: ImageErrorCode,
    message: string,
    options?: {
      retryable?: boolean;
      provider?: string;
      details?: unknown;
      cause?: unknown;
    },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'ImageProviderError';
    this.code = code;
    this.retryable = options?.retryable ?? false;
    this.provider = options?.provider;
    this.details = options?.details ?? null;
  }
}

export function isRetryableImageError(error: unknown): boolean {
  if (error instanceof ImageProviderError) {
    return error.retryable && error.code !== 'AUTH' && error.code !== 'CONFIG';
  }
  return false;
}
