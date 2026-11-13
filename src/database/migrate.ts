import type { AppDatabase } from './connection.js';
import { getDatabase, openDatabase, resolveDatabasePath, withTransaction } from './connection.js';
import { migration001CreateProjects } from './migrations/001_create_projects.js';
import { migration002CreateJobs } from './migrations/002_create_jobs.js';
import { migration003CreateAssets } from './migrations/003_create_assets.js';
import { migration004CreateWorkflowLogs } from './migrations/004_create_workflow_logs.js';
import { migration005CreateJobSteps } from './migrations/005_create_job_steps.js';
import { migration006CreateContentReviews } from './migrations/006_create_content_reviews.js';
import { migration007CreateAuthAndMembership } from './migrations/007_create_auth_and_membership.js';
import { migration008JapaneseVocabAndUploads } from './migrations/008_japanese_vocab_and_uploads.js';
import { logger } from '../utils/logger.js';

export interface Migration {
  id: string;
  description: string;
  up: (db: AppDatabase) => void;
}

export const MIGRATIONS: Migration[] = [
  migration001CreateProjects,
  migration002CreateJobs,
  migration003CreateAssets,
  migration004CreateWorkflowLogs,
  migration005CreateJobSteps,
  migration006CreateContentReviews,
  migration007CreateAuthAndMembership,
  migration008JapaneseVocabAndUploads,
];

function ensureMigrationsTable(db: AppDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY NOT NULL,
      description TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);
}

export function getAppliedMigrationIds(db = getDatabase()): Set<string> {
  ensureMigrationsTable(db);
  const rows = db
    .prepare('SELECT id FROM schema_migrations ORDER BY id ASC')
    .all() as unknown as Array<{ id: string }>;
  return new Set(rows.map((row) => row.id));
}

export function getMigrationStatus(db = getDatabase()): Array<{
  id: string;
  description: string;
  status: 'applied' | 'pending';
}> {
  const applied = getAppliedMigrationIds(db);
  return MIGRATIONS.map((migration) => ({
    id: migration.id,
    description: migration.description,
    status: applied.has(migration.id) ? 'applied' : 'pending',
  }));
}

export function runMigrations(options?: { dbPath?: string }): {
  applied: string[];
  skipped: string[];
  dbPath: string;
} {
  const dbPath = resolveDatabasePath(options?.dbPath);
  const db = openDatabase(dbPath);
  ensureMigrationsTable(db);

  const appliedIds = getAppliedMigrationIds(db);
  const applied: string[] = [];
  const skipped: string[] = [];

  for (const migration of MIGRATIONS) {
    if (appliedIds.has(migration.id)) {
      skipped.push(migration.id);
      continue;
    }

    withTransaction((txDb) => {
      migration.up(txDb);
      txDb
        .prepare(
          `INSERT INTO schema_migrations (id, description, applied_at)
           VALUES (?, ?, ?)`,
        )
        .run(migration.id, migration.description, new Date().toISOString());
    });

    applied.push(migration.id);
    logger.info({ migrationId: migration.id }, 'Applied database migration');
  }

  return { applied, skipped, dbPath };
}

export function printMigrationStatus(options?: { dbPath?: string }): void {
  const dbPath = resolveDatabasePath(options?.dbPath);
  openDatabase(dbPath);
  const status = getMigrationStatus();
  console.log(`Database: ${dbPath}`);
  for (const row of status) {
    console.log(`${row.status.toUpperCase().padEnd(8)} ${row.id} — ${row.description}`);
  }
}
