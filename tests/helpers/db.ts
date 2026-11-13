import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { closeDatabase, openDatabase } from '../../src/database/connection.js';
import { runMigrations } from '../../src/database/migrate.js';

export function withTempDatabase(): {
  dbPath: string;
  cleanup: () => void;
} {
  const dir = mkdtempSync(path.join(tmpdir(), 'harness-phase2-'));
  const dbPath = path.join(dir, 'test.sqlite');
  closeDatabase();
  openDatabase(dbPath);
  runMigrations({ dbPath });

  return {
    dbPath,
    cleanup: () => {
      closeDatabase();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
