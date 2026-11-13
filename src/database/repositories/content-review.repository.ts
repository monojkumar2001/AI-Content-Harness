import { v4 as uuidv4 } from 'uuid';
import { getDatabase, withTransaction, type AppDatabase } from '../connection.js';
import type {
  ContentReviewAction,
  ContentReviewHistoryRow,
  ContentReviewRow,
  ContentReviewStatus,
} from '../types.js';

export interface CreateContentReviewInput {
  projectId: string;
  jobId: string;
  renderedAssetId: string;
  version: number;
  status?: ContentReviewStatus;
  reviewNotes?: string | null;
  revisionInstructions?: string | null;
  reviewedBy?: string | null;
}

export interface CreateContentReviewHistoryInput {
  reviewId: string;
  action: ContentReviewAction;
  previousStatus?: ContentReviewStatus | null;
  newStatus: ContentReviewStatus;
  notes?: string | null;
  actorId?: string | null;
}

export interface ListContentReviewsFilter {
  projectId?: string;
  jobId?: string;
  status?: ContentReviewStatus;
  limit: number;
  offset: number;
}

function mapReview(row: ContentReviewRow): ContentReviewRow {
  return row;
}

export function createContentReview(
  input: CreateContentReviewInput,
  db: AppDatabase = getDatabase(),
): ContentReviewRow {
  const id = uuidv4();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO content_reviews
      (id, project_id, job_id, rendered_asset_id, version, status,
       review_notes, revision_instructions, reviewed_by, created_at, updated_at, reviewed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
  ).run(
    id,
    input.projectId,
    input.jobId,
    input.renderedAssetId,
    input.version,
    input.status ?? 'pending_review',
    input.reviewNotes ?? null,
    input.revisionInstructions ?? null,
    input.reviewedBy ?? null,
    now,
    now,
  );
  const row = getContentReviewById(id, db);
  if (!row) throw new Error('Failed to create content review');
  return row;
}

export function createContentReviewHistory(
  input: CreateContentReviewHistoryInput,
  db: AppDatabase = getDatabase(),
): ContentReviewHistoryRow {
  const id = uuidv4();
  const createdAt = new Date().toISOString();
  db.prepare(
    `INSERT INTO content_review_history
      (id, review_id, action, previous_status, new_status, notes, actor_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.reviewId,
    input.action,
    input.previousStatus ?? null,
    input.newStatus,
    input.notes ?? null,
    input.actorId ?? null,
    createdAt,
  );
  const row = db
    .prepare('SELECT * FROM content_review_history WHERE id = ?')
    .get(id) as unknown as ContentReviewHistoryRow | undefined;
  if (!row) throw new Error('Failed to create content review history');
  return row;
}

export function getContentReviewById(
  id: string,
  db: AppDatabase = getDatabase(),
): ContentReviewRow | null {
  const row = db
    .prepare('SELECT * FROM content_reviews WHERE id = ?')
    .get(id) as unknown as ContentReviewRow | undefined;
  return row ? mapReview(row) : null;
}

export function getContentReviewsByJob(
  jobId: string,
  db: AppDatabase = getDatabase(),
): ContentReviewRow[] {
  return db
    .prepare(
      `SELECT * FROM content_reviews WHERE job_id = ? ORDER BY version DESC, created_at DESC`,
    )
    .all(jobId) as unknown as ContentReviewRow[];
}

export function getLatestContentReviewForJob(
  jobId: string,
  db: AppDatabase = getDatabase(),
): ContentReviewRow | null {
  const row = db
    .prepare(
      `SELECT * FROM content_reviews WHERE job_id = ? ORDER BY version DESC LIMIT 1`,
    )
    .get(jobId) as unknown as ContentReviewRow | undefined;
  return row ?? null;
}

export function getContentReviewByJobAndAsset(
  jobId: string,
  renderedAssetId: string,
  db: AppDatabase = getDatabase(),
): ContentReviewRow | null {
  const row = db
    .prepare(
      `SELECT * FROM content_reviews
       WHERE job_id = ? AND rendered_asset_id = ?
       ORDER BY version DESC LIMIT 1`,
    )
    .get(jobId, renderedAssetId) as unknown as ContentReviewRow | undefined;
  return row ?? null;
}

export function getMaxReviewVersionForJob(
  jobId: string,
  db: AppDatabase = getDatabase(),
): number {
  const row = db
    .prepare(`SELECT MAX(version) AS max_version FROM content_reviews WHERE job_id = ?`)
    .get(jobId) as unknown as { max_version: number | null } | undefined;
  return row?.max_version ?? 0;
}

export function listContentReviews(filter: ListContentReviewsFilter): {
  rows: ContentReviewRow[];
  total: number;
} {
  const db = getDatabase();
  const where: string[] = [];
  const params: Array<string | number> = [];

  if (filter.projectId) {
    where.push('project_id = ?');
    params.push(filter.projectId);
  }
  if (filter.jobId) {
    where.push('job_id = ?');
    params.push(filter.jobId);
  }
  if (filter.status) {
    where.push('status = ?');
    params.push(filter.status);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const totalRow = db
    .prepare(`SELECT COUNT(*) AS count FROM content_reviews ${whereSql}`)
    .get(...params) as unknown as { count: number };
  const rows = db
    .prepare(
      `SELECT * FROM content_reviews ${whereSql}
       ORDER BY created_at DESC
       LIMIT ? OFFSET ?`,
    )
    .all(...params, filter.limit, filter.offset) as unknown as ContentReviewRow[];

  return { rows, total: Number(totalRow.count) };
}

export function getContentReviewHistory(
  reviewId: string,
  db: AppDatabase = getDatabase(),
): ContentReviewHistoryRow[] {
  return db
    .prepare(
      `SELECT * FROM content_review_history
       WHERE review_id = ?
       ORDER BY created_at ASC`,
    )
    .all(reviewId) as unknown as ContentReviewHistoryRow[];
}

export function updateContentReviewStatus(
  id: string,
  input: {
    status: ContentReviewStatus;
    reviewNotes?: string | null;
    revisionInstructions?: string | null;
    reviewedBy?: string | null;
    reviewedAt?: string | null;
  },
  db: AppDatabase = getDatabase(),
): ContentReviewRow {
  const current = getContentReviewById(id, db);
  if (!current) throw new Error('Content review not found for update');
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE content_reviews
     SET status = ?,
         review_notes = ?,
         revision_instructions = ?,
         reviewed_by = ?,
         reviewed_at = ?,
         updated_at = ?
     WHERE id = ?`,
  ).run(
    input.status,
    input.reviewNotes !== undefined ? input.reviewNotes : current.review_notes,
    input.revisionInstructions !== undefined
      ? input.revisionInstructions
      : current.revision_instructions,
    input.reviewedBy !== undefined ? input.reviewedBy : current.reviewed_by,
    input.reviewedAt !== undefined ? input.reviewedAt : current.reviewed_at,
    now,
    id,
  );
  const row = getContentReviewById(id, db);
  if (!row) throw new Error('Failed to update content review');
  return row;
}

export function supersedeOpenReviewsForJob(
  jobId: string,
  exceptReviewId: string | null,
  actorId: string | null,
  notes: string,
  db: AppDatabase = getDatabase(),
): ContentReviewRow[] {
  const open = db
    .prepare(
      `SELECT * FROM content_reviews
       WHERE job_id = ?
         AND status IN ('pending_review', 'revision_requested')
         ${exceptReviewId ? 'AND id != ?' : ''}`,
    )
    .all(...(exceptReviewId ? [jobId, exceptReviewId] : [jobId])) as unknown as ContentReviewRow[];

  const superseded: ContentReviewRow[] = [];
  for (const review of open) {
    const updated = updateContentReviewStatus(
      review.id,
      { status: 'superseded', reviewedAt: null },
      db,
    );
    createContentReviewHistory(
      {
        reviewId: review.id,
        action: 'superseded',
        previousStatus: review.status,
        newStatus: 'superseded',
        notes,
        actorId,
      },
      db,
    );
    superseded.push(updated);
  }
  return superseded;
}

export function withReviewTransaction<T>(fn: (db: AppDatabase) => T): T {
  return withTransaction(fn);
}
