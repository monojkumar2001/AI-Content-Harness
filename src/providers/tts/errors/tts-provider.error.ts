export type TtsErrorCode =
  | 'AUTH'
  | 'RATE_LIMIT'
  | 'TIMEOUT'
  | 'NETWORK'
  | 'INVALID_RESPONSE'
  | 'INVALID_AUDIO'
  | 'INVALID_TEXT'
  | 'PROVIDER_UNAVAILABLE'
  | 'CONFIG'
  | 'STORAGE'
  | 'CANCELLED'
  | 'UNKNOWN';

export class TtsProviderError extends Error {
  readonly code: TtsErrorCode;
  readonly retryable: boolean;
  readonly provider: string | undefined;
  readonly details: unknown;

  constructor(
    code: TtsErrorCode,
    message: string,
    options?: {
      retryable?: boolean;
      provider?: string;
      details?: unknown;
      cause?: unknown;
    },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'TtsProviderError';
    this.code = code;
    this.retryable = options?.retryable ?? false;
    this.provider = options?.provider;
    this.details = options?.details ?? null;
  }
}

export function isRetryableTtsError(error: unknown): boolean {
  if (error instanceof TtsProviderError) {
    return (
      error.retryable &&
      error.code !== 'AUTH' &&
      error.code !== 'CONFIG' &&
      error.code !== 'CANCELLED' &&
      error.code !== 'INVALID_TEXT'
    );
  }
  return false;
}
