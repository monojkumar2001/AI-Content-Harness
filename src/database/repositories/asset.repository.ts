import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from '../connection.js';
import type { AssetRow, FileType } from '../types.js';
import { toJsonString } from '../../utils/json.js';

export interface CreateAssetInput {
  projectId: string;
  jobId?: string | null;
  filename: string;
  originalFilename: string;
  filePath: string;
  fileType: FileType;
  mimeType: string;
  fileSize: number;
  metadata?: Record<string, unknown> | null;
}

export function createAsset(input: CreateAssetInput): AssetRow {
  const id = uuidv4();
  const createdAt = new Date().toISOString();
  getDatabase()
    .prepare(
      `INSERT INTO assets
        (id, project_id, job_id, filename, original_filename, file_path, file_type,
         mime_type, file_size, metadata, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.projectId,
      input.jobId ?? null,
      input.filename,
      input.originalFilename,
      input.filePath,
      input.fileType,
      input.mimeType,
      input.fileSize,
      input.metadata == null ? null : toJsonString(input.metadata),
      createdAt,
    );
  const asset = getAssetById(id);
  if (!asset) {
    throw new Error('Failed to create asset');
  }
  return asset;
}

export function getAssetById(id: string): AssetRow | null {
  const row = getDatabase()
    .prepare('SELECT * FROM assets WHERE id = ?')
    .get(id) as unknown as AssetRow | undefined;
  return row ?? null;
}

export function getAssetsByJob(jobId: string): AssetRow[] {
  return getDatabase()
    .prepare('SELECT * FROM assets WHERE job_id = ? ORDER BY created_at ASC')
    .all(jobId) as unknown as AssetRow[];
}

export function getAssetsByProject(projectId: string): AssetRow[] {
  return getDatabase()
    .prepare('SELECT * FROM assets WHERE project_id = ? ORDER BY created_at ASC')
    .all(projectId) as unknown as AssetRow[];
}

export function deleteAsset(id: string): boolean {
  const result = getDatabase().prepare('DELETE FROM assets WHERE id = ?').run(id);
  return Number(result.changes) > 0;
}
