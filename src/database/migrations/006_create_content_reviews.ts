import type { AppDatabase } from '../connection.js';
import type { Migration } from '../migrate.js';

export const migration006CreateContentReviews: Migration = {
  id: '006_create_content_reviews',
  description: 'Create content_reviews and content_review_history tables for editorial approval',
  up(db: AppDatabase) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS content_reviews (
        id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL,
        job_id TEXT NOT NULL,
        rendered_asset_id TEXT NOT NULL,
        version INTEGER NOT NULL CHECK (version >= 1),
        status TEXT NOT NULL CHECK (
          status IN (
            'pending_review',
            'approved',
            'rejected',
            'revision_requested',
            'superseded'
          )
        ) DEFAULT 'pending_review',
        review_notes TEXT,
        revision_instructions TEXT,
        reviewed_by TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        reviewed_at TEXT,
        UNIQUE(job_id, version),
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
        FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
        FOREIGN KEY (rendered_asset_id) REFERENCES assets(id) ON DELETE RESTRICT
      );

      CREATE INDEX IF NOT EXISTS idx_content_reviews_project_id ON content_reviews(project_id);
      CREATE INDEX IF NOT EXISTS idx_content_reviews_job_id ON content_reviews(job_id);
      CREATE INDEX IF NOT EXISTS idx_content_reviews_status ON content_reviews(status);
      CREATE INDEX IF NOT EXISTS idx_content_reviews_rendered_asset_id
        ON content_reviews(rendered_asset_id);
      CREATE INDEX IF NOT EXISTS idx_content_reviews_job_status
        ON content_reviews(job_id, status);

      CREATE TABLE IF NOT EXISTS content_review_history (
        id TEXT PRIMARY KEY NOT NULL,
        review_id TEXT NOT NULL,
        action TEXT NOT NULL CHECK (
          action IN (
            'created',
            'approved',
            'rejected',
            'revision_requested',
            'superseded'
          )
        ),
        previous_status TEXT,
        new_status TEXT NOT NULL CHECK (
          new_status IN (
            'pending_review',
            'approved',
            'rejected',
            'revision_requested',
            'superseded'
          )
        ),
        notes TEXT,
        actor_id TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (review_id) REFERENCES content_reviews(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_content_review_history_review_id
        ON content_review_history(review_id);
      CREATE INDEX IF NOT EXISTS idx_content_review_history_created_at
        ON content_review_history(created_at);
    `);
  },
};
