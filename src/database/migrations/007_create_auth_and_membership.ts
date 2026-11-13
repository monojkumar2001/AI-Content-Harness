import type { AppDatabase } from '../connection.js';
import type { Migration } from '../migrate.js';

/**
 * Phase 11 auth foundation.
 * Legacy projects keep owner_user_id NULL until explicitly claimed
 * (AUTH_ALLOW_LEGACY_CLAIM) — they are not silently reassigned.
 */
export const migration007CreateAuthAndMembership: Migration = {
  id: '007_create_auth_and_membership',
  description: 'Create users, auth_sessions, project_members; add projects.owner_user_id',
  up(db: AppDatabase) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY NOT NULL,
        email TEXT NOT NULL,
        email_normalized TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        display_name TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('active', 'disabled')) DEFAULT 'active',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_login_at TEXT,
        UNIQUE(email_normalized)
      );

      CREATE INDEX IF NOT EXISTS idx_users_email_normalized ON users(email_normalized);
      CREATE INDEX IF NOT EXISTS idx_users_status ON users(status);

      CREATE TABLE IF NOT EXISTS auth_sessions (
        id TEXT PRIMARY KEY NOT NULL,
        user_id TEXT NOT NULL,
        token_hash TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        revoked_at TEXT,
        created_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        user_agent TEXT,
        ip_hash TEXT,
        UNIQUE(token_hash),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_id ON auth_sessions(user_id);
      CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires_at ON auth_sessions(expires_at);
      CREATE INDEX IF NOT EXISTS idx_auth_sessions_token_hash ON auth_sessions(token_hash);

      CREATE TABLE IF NOT EXISTS project_members (
        id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('owner', 'editor', 'reviewer')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(project_id, user_id),
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_project_members_project_id ON project_members(project_id);
      CREATE INDEX IF NOT EXISTS idx_project_members_user_id ON project_members(user_id);
      CREATE INDEX IF NOT EXISTS idx_project_members_role ON project_members(role);
    `);

    // Additive ownership column for existing projects (nullable = unclaimed legacy).
    const cols = db.prepare(`PRAGMA table_info(projects)`).all() as unknown as Array<{
      name: string;
    }>;
    if (!cols.some((c) => c.name === 'owner_user_id')) {
      db.exec(`ALTER TABLE projects ADD COLUMN owner_user_id TEXT;`);
    }

    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_projects_owner_user_id ON projects(owner_user_id);
    `);
  },
};
