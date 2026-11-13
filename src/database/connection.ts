import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

/**
 * SQLite driver note:
 * Phase 2 specifies better-sqlite3, but native compilation requires Visual Studio
 * C++ build tools on this Windows host. We use Node's built-in `node:sqlite`
 * (DatabaseSync) which provides the same sync prepared-statement model.
 */
export type AppDatabase = DatabaseSync;

let db: AppDatabase | null = null;
let connectedPath: string | null = null;

export function resolveDatabasePath(overridePath?: string): string {
  return path.resolve(overridePath ?? env.DATABASE_PATH);
}

export function ensureDatabaseDirectory(dbPath: string): void {
  mkdirSync(path.dirname(dbPath), { recursive: true });
}

export function openDatabase(dbPath = resolveDatabasePath()): AppDatabase {
  if (db && connectedPath === dbPath) {
    return db;
  }
  if (db) {
    closeDatabase();
  }

  ensureDatabaseDirectory(dbPath);
  db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  connectedPath = dbPath;
  logger.info({ dbPath }, 'SQLite connection ready');
  return db;
}

export function getDatabase(): AppDatabase {
  if (!db) {
    return openDatabase();
  }
  return db;
}

export function closeDatabase(): void {
  if (db) {
    db.close();
    db = null;
    connectedPath = null;
  }
}

export function withTransaction<T>(fn: (database: AppDatabase) => T): T {
  const database = getDatabase();
  database.exec('BEGIN IMMEDIATE');
  try {
    const result = fn(database);
    database.exec('COMMIT');
    return result;
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}
