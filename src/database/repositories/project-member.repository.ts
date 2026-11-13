import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from '../connection.js';
import type { ProjectMemberRole, ProjectMemberRow } from '../types.js';

function nowIso(): string {
  return new Date().toISOString();
}

export function createProjectMember(input: {
  projectId: string;
  userId: string;
  role: ProjectMemberRole;
}): ProjectMemberRow {
  const id = uuidv4();
  const ts = nowIso();
  getDatabase()
    .prepare(
      `INSERT INTO project_members
        (id, project_id, user_id, role, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(id, input.projectId, input.userId, input.role, ts, ts);
  const row = getProjectMember(input.projectId, input.userId);
  if (!row) throw new Error('Failed to create project member');
  return row;
}

export function getProjectMember(
  projectId: string,
  userId: string,
): ProjectMemberRow | null {
  const row = getDatabase()
    .prepare(
      `SELECT * FROM project_members WHERE project_id = ? AND user_id = ?`,
    )
    .get(projectId, userId) as unknown as ProjectMemberRow | undefined;
  return row ?? null;
}

export function listProjectMembers(projectId: string): ProjectMemberRow[] {
  return getDatabase()
    .prepare(
      `SELECT * FROM project_members WHERE project_id = ? ORDER BY created_at ASC`,
    )
    .all(projectId) as unknown as ProjectMemberRow[];
}

export function listMembershipsForUser(userId: string): ProjectMemberRow[] {
  return getDatabase()
    .prepare(
      `SELECT * FROM project_members WHERE user_id = ? ORDER BY created_at DESC`,
    )
    .all(userId) as unknown as ProjectMemberRow[];
}

export function updateProjectMemberRole(
  projectId: string,
  userId: string,
  role: ProjectMemberRole,
): ProjectMemberRow | null {
  getDatabase()
    .prepare(
      `UPDATE project_members SET role = ?, updated_at = ? WHERE project_id = ? AND user_id = ?`,
    )
    .run(role, nowIso(), projectId, userId);
  return getProjectMember(projectId, userId);
}

export function deleteProjectMember(projectId: string, userId: string): boolean {
  const result = getDatabase()
    .prepare(`DELETE FROM project_members WHERE project_id = ? AND user_id = ?`)
    .run(projectId, userId);
  return Number(result.changes) > 0;
}
