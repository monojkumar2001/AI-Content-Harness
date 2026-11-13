import type { AppDatabase } from '../connection.js';
import type { Migration } from '../migrate.js';

export const migration004CreateWorkflowLogs: Migration = {
  id: '004_create_workflow_logs',
  description: 'Create workflow_logs table',
  up(db: AppDatabase) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS workflow_logs (
        id TEXT PRIMARY KEY NOT NULL,
        job_id TEXT NOT NULL,
        step_name TEXT NOT NULL,
        level TEXT NOT NULL CHECK (level IN ('debug', 'info', 'warn', 'error')),
        message TEXT NOT NULL,
        metadata TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_workflow_logs_job_id ON workflow_logs(job_id);
      CREATE INDEX IF NOT EXISTS idx_workflow_logs_created_at ON workflow_logs(created_at);
      CREATE INDEX IF NOT EXISTS idx_workflow_logs_level ON workflow_logs(level);
    `);
  },
};
