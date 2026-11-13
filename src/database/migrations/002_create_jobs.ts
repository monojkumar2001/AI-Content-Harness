import type { AppDatabase } from '../connection.js';
import type { Migration } from '../migrate.js';

export const migration002CreateJobs: Migration = {
  id: '002_create_jobs',
  description: 'Create jobs table',
  up(db: AppDatabase) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL,
        title TEXT NOT NULL,
        topic TEXT NOT NULL,
        pipeline_type TEXT NOT NULL CHECK (pipeline_type IN ('general', 'dental_asmr', 'custom')),
        status TEXT NOT NULL CHECK (status IN ('pending', 'queued', 'processing', 'completed', 'failed', 'cancelled')) DEFAULT 'pending',
        input_data TEXT NOT NULL DEFAULT '{}',
        output_data TEXT,
        error_message TEXT,
        progress INTEGER NOT NULL DEFAULT 0 CHECK (progress >= 0 AND progress <= 100),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        started_at TEXT,
        completed_at TEXT,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_jobs_project_id ON jobs(project_id);
      CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);
      CREATE INDEX IF NOT EXISTS idx_jobs_created_at ON jobs(created_at);
    `);
  },
};
