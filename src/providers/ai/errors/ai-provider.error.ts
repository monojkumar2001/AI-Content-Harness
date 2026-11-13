export type AiErrorCode =
  | 'AUTH'
  | 'RATE_LIMIT'
  | 'TIMEOUT'
  | 'NETWORK'
  | 'INVALID_RESPONSE'
  | 'INVALID_STRUCTURED_OUTPUT'
  | 'PROVIDER_UNAVAILABLE'
  | 'CONFIG'
  | 'UNKNOWN';

export class AiProviderError extends Error {
  readonly code: AiErrorCode;
  readonly retryable: boolean;
  readonly provider: string | undefined;
  readonly details: unknown;

  constructor(
    code: AiErrorCode,
    message: string,
    options?: {
      retryable?: boolean;
      provider?: string;
      details?: unknown;
      cause?: unknown;
    },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'AiProviderError';
    this.code = code;
    this.retryable = options?.retryable ?? false;
    this.provider = options?.provider;
    this.details = options?.details ?? null;
  }
}

export function isRetryableAiError(error: unknown): boolean {
  if (error instanceof AiProviderError) {
    return error.retryable && error.code !== 'AUTH' && error.code !== 'CONFIG';
  }
  return false;
}
