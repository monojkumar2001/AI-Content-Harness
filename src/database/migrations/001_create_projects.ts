import type { AppDatabase } from '../connection.js';
import type { Migration } from '../migrate.js';

export const migration001CreateProjects: Migration = {
  id: '001_create_projects',
  description: 'Create projects table',
  up(db: AppDatabase) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        description TEXT,
        pipeline_type TEXT NOT NULL CHECK (pipeline_type IN ('general', 'dental_asmr', 'custom')),
        platform TEXT NOT NULL CHECK (platform IN ('youtube', 'facebook', 'instagram', 'other')),
        settings TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL CHECK (status IN ('active', 'archived', 'draft')) DEFAULT 'active',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_projects_pipeline_type ON projects(pipeline_type);
      CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(status);
      CREATE INDEX IF NOT EXISTS idx_projects_created_at ON projects(created_at);
    `);
  },
};
