import { AppError } from '../core/errors/AppError.js';

export function toJsonString(value: unknown): string {
  try {
    return JSON.stringify(value ?? {});
  } catch (error) {
    throw new AppError(400, 'Failed to serialize JSON value', {
      code: 'JSON_SERIALIZE_ERROR',
      details: { message: error instanceof Error ? error.message : String(error) },
    });
  }
}

export function parseJson<T = unknown>(raw: string | null | undefined, fallback: T): T {
  if (raw == null || raw === '') {
    return fallback;
  }
  try {
    return JSON.parse(raw) as T;
  } catch (error) {
    throw new AppError(500, 'Failed to parse JSON value from database', {
      code: 'JSON_PARSE_ERROR',
      details: { message: error instanceof Error ? error.message : String(error) },
    });
  }
}
