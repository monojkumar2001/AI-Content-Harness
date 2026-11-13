export type CompositionErrorCode =
  | 'INVALID_CONFIG'
  | 'INVALID_INPUT'
  | 'MISSING_SOURCE'
  | 'VOICEOVER_ORDER'
  | 'VOICEOVER_OVERFLOW'
  | 'MUSIC_INVALID'
  | 'SUBTITLE_INVALID'
  | 'FONT_UNAVAILABLE'
  | 'RENDER_FAILED'
  | 'INVALID_OUTPUT'
  | 'CANCELLED'
  | 'TIMEOUT'
  | 'STORAGE'
  | 'DISK_SPACE'
  | 'NOT_AVAILABLE'
  | 'UNKNOWN';

export class CompositionError extends Error {
  readonly code: CompositionErrorCode;
  readonly retryable: boolean;
  readonly details?: Record<string, unknown>;
  override readonly cause?: unknown;

  constructor(
    code: CompositionErrorCode,
    message: string,
    options?: {
      retryable?: boolean;
      details?: Record<string, unknown>;
      cause?: unknown;
    },
  ) {
    super(message);
    this.name = 'CompositionError';
    this.code = code;
    this.retryable = options?.retryable ?? false;
    if (options?.details) this.details = options.details;
    if (options?.cause !== undefined) this.cause = options.cause;
  }
}

export function isRetryableCompositionError(error: unknown): boolean {
  return error instanceof CompositionError && error.retryable;
}
