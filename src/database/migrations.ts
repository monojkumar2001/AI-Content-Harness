import { getDb } from './client.js';
import { SCHEMA_SQL } from './schema.js';

/** Idempotent schema bootstrap used at process start. */
export function runMigrations(): void {
  getDb().exec(SCHEMA_SQL);
}
