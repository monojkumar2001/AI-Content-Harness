import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from '../connection.js';
import type { SubtitleSegmentRow, SubtitleSegmentSource } from '../types.js';

export interface CreateSubtitleSegmentInput {
  projectId: string;
  assetId: string;
  jobId?: string | null;
  text: string;
  startSeconds: number;
  endSeconds: number;
  language?: string | null;
  source: SubtitleSegmentSource;
}

export function createSubtitleSegment(input: CreateSubtitleSegmentInput): SubtitleSegmentRow {
  const id = uuidv4();
  const createdAt = new Date().toISOString();
  getDatabase()
    .prepare(
      `INSERT INTO subtitle_segments
        (id, project_id, asset_id, job_id, text, start_seconds, end_seconds, language, source, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.projectId,
      input.assetId,
      input.jobId ?? null,
      input.text,
      input.startSeconds,
      input.endSeconds,
      input.language ?? null,
      input.source,
      createdAt,
    );
  const row = getSubtitleSegmentById(id);
  if (!row) {
    throw new Error('Failed to create subtitle segment');
  }
  return row;
}

export function getSubtitleSegmentById(id: string): SubtitleSegmentRow | null {
  const row = getDatabase()
    .prepare('SELECT * FROM subtitle_segments WHERE id = ?')
    .get(id) as unknown as SubtitleSegmentRow | undefined;
  return row ?? null;
}

export function listSubtitleSegmentsByAsset(assetId: string): SubtitleSegmentRow[] {
  return getDatabase()
    .prepare(
      'SELECT * FROM subtitle_segments WHERE asset_id = ? ORDER BY start_seconds ASC',
    )
    .all(assetId) as unknown as SubtitleSegmentRow[];
}

export function listSubtitleSegmentsByProject(projectId: string): SubtitleSegmentRow[] {
  return getDatabase()
    .prepare(
      'SELECT * FROM subtitle_segments WHERE project_id = ? ORDER BY start_seconds ASC',
    )
    .all(projectId) as unknown as SubtitleSegmentRow[];
}

export function listSubtitleSegmentsByJob(jobId: string): SubtitleSegmentRow[] {
  return getDatabase()
    .prepare(
      'SELECT * FROM subtitle_segments WHERE job_id = ? ORDER BY start_seconds ASC',
    )
    .all(jobId) as unknown as SubtitleSegmentRow[];
}

export function deleteSubtitleSegmentsByJob(jobId: string): number {
  const result = getDatabase()
    .prepare('DELETE FROM subtitle_segments WHERE job_id = ?')
    .run(jobId);
  return Number(result.changes);
}
