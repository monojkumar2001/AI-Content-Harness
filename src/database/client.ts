import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { env } from '../config/env.js';
import { logger } from '../logger.js';
import { SCHEMA_SQL } from './schema.js';

let db: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (db) {
    return db;
  }

  const dbPath = path.resolve(env.DATABASE_PATH);
  mkdirSync(path.dirname(dbPath), { recursive: true });

  db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA_SQL);
  logger.info({ dbPath }, 'SQLite database ready (node:sqlite)');
  return db;
}

export function closeDb(): void {
  if (db) {
    db.close();
    db = null;
  }
}
