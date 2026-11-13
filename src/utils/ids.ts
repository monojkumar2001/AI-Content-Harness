import { validate as uuidValidate, version as uuidVersion } from 'uuid';
import { AppError } from '../core/errors/AppError.js';

export function assertUuid(value: string, field = 'id'): string {
  if (!uuidValidate(value) || uuidVersion(value) !== 4) {
    throw new AppError(400, `Invalid UUID for ${field}`, {
      code: 'INVALID_UUID',
      details: { field, value },
    });
  }
  return value;
}
