import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from '../connection.js';
import type { PipelineType, Platform, ProjectRow, ProjectStatus } from '../types.js';
import { toJsonString } from '../../utils/json.js';

function nowIso(): string {
  return new Date().toISOString();
}

export interface CreateProjectInput {
  name: string;
  description?: string | null;
  pipelineType: PipelineType;
  platform: Platform;
  settings?: Record<string, unknown>;
  status?: ProjectStatus;
  ownerUserId?: string | null;
}

export interface UpdateProjectInput {
  name?: string;
  description?: string | null;
  pipelineType?: PipelineType;
  platform?: Platform;
  settings?: Record<string, unknown>;
  status?: ProjectStatus;
}

export function createProject(input: CreateProjectInput): ProjectRow {
  const id = uuidv4();
  const ts = nowIso();
  getDatabase()
    .prepare(
      `INSERT INTO projects
        (id, name, description, pipeline_type, platform, settings, status, owner_user_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.name,
      input.description ?? null,
      input.pipelineType,
      input.platform,
      toJsonString(input.settings ?? {}),
      input.status ?? 'active',
      input.ownerUserId ?? null,
      ts,
      ts,
    );
  const project = getProjectById(id);
  if (!project) {
    throw new Error('Failed to create project');
  }
  return project;
}

export function getProjectById(id: string): ProjectRow | null {
  const row = getDatabase()
    .prepare('SELECT * FROM projects WHERE id = ?')
    .get(id) as unknown as ProjectRow | undefined;
  return row ?? null;
}

export function getAllProjects(): ProjectRow[] {
  return getDatabase()
    .prepare('SELECT * FROM projects ORDER BY created_at DESC')
    .all() as unknown as ProjectRow[];
}

export function listProjectsForUser(userId: string): ProjectRow[] {
  return getDatabase()
    .prepare(
      `SELECT p.* FROM projects p
       INNER JOIN project_members m ON m.project_id = p.id
       WHERE m.user_id = ?
       ORDER BY p.created_at DESC`,
    )
    .all(userId) as unknown as ProjectRow[];
}

export function setProjectOwner(projectId: string, ownerUserId: string): ProjectRow | null {
  getDatabase()
    .prepare(`UPDATE projects SET owner_user_id = ?, updated_at = ? WHERE id = ?`)
    .run(ownerUserId, nowIso(), projectId);
  return getProjectById(projectId);
}

export function listUnownedProjects(): ProjectRow[] {
  return getDatabase()
    .prepare(
      `SELECT * FROM projects WHERE owner_user_id IS NULL ORDER BY created_at ASC`,
    )
    .all() as unknown as ProjectRow[];
}

export function updateProject(id: string, input: UpdateProjectInput): ProjectRow | null {
  const current = getProjectById(id);
  if (!current) {
    return null;
  }

  getDatabase()
    .prepare(
      `UPDATE projects
       SET name = ?,
           description = ?,
           pipeline_type = ?,
           platform = ?,
           settings = ?,
           status = ?,
           updated_at = ?
       WHERE id = ?`,
    )
    .run(
      input.name ?? current.name,
      input.description === undefined ? current.description : input.description,
      input.pipelineType ?? current.pipeline_type,
      input.platform ?? current.platform,
      input.settings === undefined ? current.settings : toJsonString(input.settings),
      input.status ?? current.status,
      nowIso(),
      id,
    );

  return getProjectById(id);
}

export function deleteProject(id: string): boolean {
  const result = getDatabase().prepare('DELETE FROM projects WHERE id = ?').run(id);
  return Number(result.changes) > 0;
}
