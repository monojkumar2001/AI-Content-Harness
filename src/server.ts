import { mkdirSync } from 'node:fs';
import type { Server } from 'node:http';
import path from 'node:path';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { closeDatabase, openDatabase, resolveDatabasePath } from './database/connection.js';
import { runMigrations } from './database/migrate.js';
import { logger } from './utils/logger.js';
import { jobWorker } from './workflow/worker/job-worker.js';

let server: Server | null = null;
let shuttingDown = false;

function ensureStorageDirectories(): void {
  const dbPath = resolveDatabasePath();
  mkdirSync(path.dirname(dbPath), { recursive: true });
  mkdirSync(path.resolve(env.STORAGE_DIR), { recursive: true });
}

async function bootstrap(): Promise<void> {
  ensureStorageDirectories();
  openDatabase();
  const migrationResult = runMigrations();
  logger.info(
    {
      applied: migrationResult.applied,
      skipped: migrationResult.skipped,
      dbPath: migrationResult.dbPath,
    },
    'Database migrations ready',
  );

  const app = createApp();
  server = app.listen(env.PORT, () => {
    logger.info(
      {
        port: env.PORT,
        env: env.NODE_ENV,
        service: env.APP_NAME,
      },
      'Server listening',
    );
  });

  if (env.WORKER_ENABLED) {
    jobWorker.start();
  } else {
    logger.warn('Background job worker is disabled by WORKER_ENABLED');
  }
}

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  logger.info({ signal }, 'Graceful shutdown started');

  jobWorker.stop();

  await new Promise<void>((resolve) => {
    if (!server) {
      resolve();
      return;
    }
    server.close((error) => {
      if (error) {
        logger.error({ err: error.message }, 'Error while closing HTTP server');
      }
      resolve();
    });
  });

  try {
    closeDatabase();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error({ err: message }, 'Error while closing database');
  }

  logger.info('Shutdown complete');
  process.exit(0);
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});
process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});

bootstrap().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  logger.fatal({ err: message }, 'Failed to start server');
  process.exit(1);
});
