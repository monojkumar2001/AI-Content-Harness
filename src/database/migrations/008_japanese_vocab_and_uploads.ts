import type { AppDatabase } from '../connection.js';
import type { Migration } from '../migrate.js';

const PIPELINE_CHECK = `'general', 'dental_asmr', 'custom', 'japanese-vocab'`;

function rebuildPipelineCheck(db: AppDatabase): void {
  db.exec('PRAGMA foreign_keys = OFF;');

  db.exec(`
    CREATE TABLE projects_phase14 (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      pipeline_type TEXT NOT NULL CHECK (pipeline_type IN (${PIPELINE_CHECK})),
      platform TEXT NOT NULL CHECK (platform IN ('youtube', 'facebook', 'instagram', 'other')),
      settings TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL CHECK (status IN ('active', 'archived', 'draft')) DEFAULT 'active',
      owner_user_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  db.exec(`
    INSERT INTO projects_phase14 (
      id, name, description, pipeline_type, platform, settings, status,
      owner_user_id, created_at, updated_at
    )
    SELECT
      id, name, description, pipeline_type, platform, settings, status,
      owner_user_id, created_at, updated_at
    FROM projects;
  `);

  db.exec(`DROP TABLE projects;`);
  db.exec(`ALTER TABLE projects_phase14 RENAME TO projects;`);

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_projects_pipeline_type ON projects(pipeline_type);
    CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(status);
    CREATE INDEX IF NOT EXISTS idx_projects_created_at ON projects(created_at);
    CREATE INDEX IF NOT EXISTS idx_projects_owner_user_id ON projects(owner_user_id);
  `);

  db.exec(`
    CREATE TABLE jobs_phase14 (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      title TEXT NOT NULL,
      topic TEXT NOT NULL,
      pipeline_type TEXT NOT NULL CHECK (pipeline_type IN (${PIPELINE_CHECK})),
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
  `);

  db.exec(`
    INSERT INTO jobs_phase14 (
      id, project_id, title, topic, pipeline_type, status, input_data, output_data,
      error_message, progress, created_at, updated_at, started_at, completed_at
    )
    SELECT
      id, project_id, title, topic, pipeline_type, status, input_data, output_data,
      error_message, progress, created_at, updated_at, started_at, completed_at
    FROM jobs;
  `);

  db.exec(`DROP TABLE jobs;`);
  db.exec(`ALTER TABLE jobs_phase14 RENAME TO jobs;`);

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_jobs_project_id ON jobs(project_id);
    CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);
    CREATE INDEX IF NOT EXISTS idx_jobs_created_at ON jobs(created_at);
  `);

  db.exec('PRAGMA foreign_keys = ON;');
}

export const migration008JapaneseVocabAndUploads: Migration = {
  id: '008_japanese_vocab_and_uploads',
  description:
    'Allow japanese-vocab pipeline type; create subtitle_segments for user-owned uploads only',
  up(db: AppDatabase) {
    rebuildPipelineCheck(db);

    db.exec(`
      CREATE TABLE IF NOT EXISTS subtitle_segments (
        id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL,
        asset_id TEXT NOT NULL,
        job_id TEXT,
        text TEXT NOT NULL,
        start_seconds REAL NOT NULL CHECK (start_seconds >= 0),
        end_seconds REAL NOT NULL CHECK (end_seconds > start_seconds),
        language TEXT,
        source TEXT NOT NULL CHECK (source IN ('uploaded_srt', 'embedded', 'job_cues')),
        created_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
        FOREIGN KEY (asset_id) REFERENCES assets(id) ON DELETE CASCADE,
        FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE SET NULL
      );

      CREATE INDEX IF NOT EXISTS idx_subtitle_segments_project_id ON subtitle_segments(project_id);
      CREATE INDEX IF NOT EXISTS idx_subtitle_segments_asset_id ON subtitle_segments(asset_id);
      CREATE INDEX IF NOT EXISTS idx_subtitle_segments_job_id ON subtitle_segments(job_id);
      CREATE INDEX IF NOT EXISTS idx_subtitle_segments_text ON subtitle_segments(text);
    `);
  },
};
