import type { AppDatabase } from '../connection.js';
import type { Migration } from '../migrate.js';

export const migration005CreateJobSteps: Migration = {
  id: '005_create_job_steps',
  description: 'Create job_steps table for workflow orchestration',
  up(db: AppDatabase) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS job_steps (
        id TEXT PRIMARY KEY NOT NULL,
        job_id TEXT NOT NULL,
        step_name TEXT NOT NULL,
        step_order INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'skipped')) DEFAULT 'pending',
        input_data TEXT,
        output_data TEXT,
        error_message TEXT,
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 3,
        started_at TEXT,
        completed_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(job_id, step_name),
        UNIQUE(job_id, step_order),
        FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_job_steps_job_id ON job_steps(job_id);
      CREATE INDEX IF NOT EXISTS idx_job_steps_status ON job_steps(status);
      CREATE INDEX IF NOT EXISTS idx_job_steps_job_order ON job_steps(job_id, step_order);
    `);
  },
};
