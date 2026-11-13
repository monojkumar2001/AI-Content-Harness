import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from '../connection.js';
import type { JobRow, JobStatus, PipelineType } from '../types.js';
import { toJsonString } from '../../utils/json.js';

function nowIso(): string {
  return new Date().toISOString();
}

export interface CreateJobInput {
  projectId: string;
  title: string;
  topic: string;
  pipelineType: PipelineType;
  inputData?: Record<string, unknown>;
}

export interface UpdateJobInput {
  title?: string;
  topic?: string;
  pipelineType?: PipelineType;
  inputData?: Record<string, unknown>;
  outputData?: Record<string, unknown> | null;
  errorMessage?: string | null;
  progress?: number;
}

export function createJob(input: CreateJobInput): JobRow {
  const id = uuidv4();
  const ts = nowIso();
  getDatabase()
    .prepare(
      `INSERT INTO jobs
        (id, project_id, title, topic, pipeline_type, status, input_data, output_data,
         error_message, progress, created_at, updated_at, started_at, completed_at)
       VALUES (?, ?, ?, ?, ?, 'pending', ?, NULL, NULL, 0, ?, ?, NULL, NULL)`,
    )
    .run(
      id,
      input.projectId,
      input.title,
      input.topic,
      input.pipelineType,
      toJsonString(input.inputData ?? {}),
      ts,
      ts,
    );
  const job = getJobById(id);
  if (!job) {
    throw new Error('Failed to create job');
  }
  return job;
}

export function getJobById(id: string): JobRow | null {
  const row = getDatabase()
    .prepare('SELECT * FROM jobs WHERE id = ?')
    .get(id) as unknown as JobRow | undefined;
  return row ?? null;
}

export function getJobsByProject(projectId: string): JobRow[] {
  return getDatabase()
    .prepare('SELECT * FROM jobs WHERE project_id = ? ORDER BY created_at DESC')
    .all(projectId) as unknown as JobRow[];
}

export function getAllJobs(): JobRow[] {
  return getDatabase()
    .prepare('SELECT * FROM jobs ORDER BY created_at DESC')
    .all() as unknown as JobRow[];
}

export function updateJob(id: string, input: UpdateJobInput): JobRow | null {
  const current = getJobById(id);
  if (!current) {
    return null;
  }

  const progress =
    input.progress === undefined
      ? current.progress
      : Math.max(0, Math.min(100, Math.trunc(input.progress)));

  getDatabase()
    .prepare(
      `UPDATE jobs
       SET title = ?,
           topic = ?,
           pipeline_type = ?,
           input_data = ?,
           output_data = ?,
           error_message = ?,
           progress = ?,
           updated_at = ?
       WHERE id = ?`,
    )
    .run(
      input.title ?? current.title,
      input.topic ?? current.topic,
      input.pipelineType ?? current.pipeline_type,
      input.inputData === undefined ? current.input_data : toJsonString(input.inputData),
      input.outputData === undefined
        ? current.output_data
        : input.outputData === null
          ? null
          : toJsonString(input.outputData),
      input.errorMessage === undefined ? current.error_message : input.errorMessage,
      progress,
      nowIso(),
      id,
    );

  return getJobById(id);
}

export function updateJobStatus(
  id: string,
  status: JobStatus,
  options?: {
    progress?: number;
    errorMessage?: string | null;
    outputData?: Record<string, unknown> | null;
  },
): JobRow | null {
  const current = getJobById(id);
  if (!current) {
    return null;
  }

  const ts = nowIso();
  let progress = options?.progress ?? current.progress;
  if (status === 'completed') {
    progress = 100;
  }
  progress = Math.max(0, Math.min(100, Math.trunc(progress)));

  const startedAt =
    status === 'processing' && !current.started_at ? ts : current.started_at;
  const completedAt =
    status === 'completed' || status === 'failed' || status === 'cancelled'
      ? ts
      : status === 'pending'
        ? null
        : current.completed_at;

  getDatabase()
    .prepare(
      `UPDATE jobs
       SET status = ?,
           progress = ?,
           error_message = ?,
           output_data = ?,
           started_at = ?,
           completed_at = ?,
           updated_at = ?
       WHERE id = ?`,
    )
    .run(
      status,
      progress,
      options?.errorMessage === undefined ? current.error_message : options.errorMessage,
      options?.outputData === undefined
        ? current.output_data
        : options.outputData === null
          ? null
          : toJsonString(options.outputData),
      startedAt,
      completedAt,
      ts,
      id,
    );

  return getJobById(id);
}

export function deleteJob(id: string): boolean {
  const result = getDatabase().prepare('DELETE FROM jobs WHERE id = ?').run(id);
  return Number(result.changes) > 0;
}

/**
 * Atomically claim the oldest queued job for a single-process worker.
 * Returns null when no job is available.
 */
export function claimNextQueuedJob(): JobRow | null {
  const db = getDatabase();
  db.exec('BEGIN IMMEDIATE');
  try {
    const row = db
      .prepare(
        `SELECT * FROM jobs
         WHERE status = 'queued'
         ORDER BY created_at ASC
         LIMIT 1`,
      )
      .get() as unknown as JobRow | undefined;

    if (!row) {
      db.exec('COMMIT');
      return null;
    }

    const ts = nowIso();
    const result = db
      .prepare(
        `UPDATE jobs
         SET status = 'processing',
             started_at = COALESCE(started_at, ?),
             updated_at = ?,
             error_message = NULL
         WHERE id = ? AND status = 'queued'`,
      )
      .run(ts, ts, row.id);

    if (Number(result.changes) !== 1) {
      db.exec('COMMIT');
      return null;
    }

    db.exec('COMMIT');
    return getJobById(row.id);
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

/** Re-queue jobs left in processing after an unexpected process exit. */
export function recoverInterruptedJobs(): number {
  const result = getDatabase()
    .prepare(
      `UPDATE jobs
       SET status = 'queued',
           updated_at = ?,
           completed_at = NULL
       WHERE status = 'processing'`,
    )
    .run(nowIso());
  return Number(result.changes);
}
