import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from '../connection.js';
import type { JobStepRow, JobStepStatus } from '../types.js';
import { toJsonString } from '../../utils/json.js';

function nowIso(): string {
  return new Date().toISOString();
}

export interface CreateJobStepInput {
  jobId: string;
  stepName: string;
  stepOrder: number;
  maxAttempts?: number;
  inputData?: Record<string, unknown> | null;
}

export function createJobStep(input: CreateJobStepInput): JobStepRow {
  const id = uuidv4();
  const ts = nowIso();
  getDatabase()
    .prepare(
      `INSERT INTO job_steps
        (id, job_id, step_name, step_order, status, input_data, output_data, error_message,
         attempts, max_attempts, started_at, completed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'pending', ?, NULL, NULL, 0, ?, NULL, NULL, ?, ?)`,
    )
    .run(
      id,
      input.jobId,
      input.stepName,
      input.stepOrder,
      input.inputData == null ? null : toJsonString(input.inputData),
      input.maxAttempts ?? 3,
      ts,
      ts,
    );
  const row = getJobStepById(id);
  if (!row) {
    throw new Error('Failed to create job step');
  }
  return row;
}

export function getJobStepById(id: string): JobStepRow | null {
  const row = getDatabase()
    .prepare('SELECT * FROM job_steps WHERE id = ?')
    .get(id) as unknown as JobStepRow | undefined;
  return row ?? null;
}

export function getJobStepsByJob(jobId: string): JobStepRow[] {
  return getDatabase()
    .prepare('SELECT * FROM job_steps WHERE job_id = ? ORDER BY step_order ASC')
    .all(jobId) as unknown as JobStepRow[];
}

export function getJobStepByName(jobId: string, stepName: string): JobStepRow | null {
  const row = getDatabase()
    .prepare('SELECT * FROM job_steps WHERE job_id = ? AND step_name = ?')
    .get(jobId, stepName) as unknown as JobStepRow | undefined;
  return row ?? null;
}

export function updateJobStep(
  id: string,
  patch: {
    status?: JobStepStatus;
    inputData?: Record<string, unknown> | null;
    outputData?: Record<string, unknown> | null;
    errorMessage?: string | null;
    attempts?: number;
    startedAt?: string | null;
    completedAt?: string | null;
  },
): JobStepRow | null {
  const current = getJobStepById(id);
  if (!current) {
    return null;
  }

  getDatabase()
    .prepare(
      `UPDATE job_steps
       SET status = ?,
           input_data = ?,
           output_data = ?,
           error_message = ?,
           attempts = ?,
           started_at = ?,
           completed_at = ?,
           updated_at = ?
       WHERE id = ?`,
    )
    .run(
      patch.status ?? current.status,
      patch.inputData === undefined
        ? current.input_data
        : patch.inputData === null
          ? null
          : toJsonString(patch.inputData),
      patch.outputData === undefined
        ? current.output_data
        : patch.outputData === null
          ? null
          : toJsonString(patch.outputData),
      patch.errorMessage === undefined ? current.error_message : patch.errorMessage,
      patch.attempts ?? current.attempts,
      patch.startedAt === undefined ? current.started_at : patch.startedAt,
      patch.completedAt === undefined ? current.completed_at : patch.completedAt,
      nowIso(),
      id,
    );

  return getJobStepById(id);
}

export function resetFailedStepsForRetry(jobId: string): number {
  const result = getDatabase()
    .prepare(
      `UPDATE job_steps
       SET status = 'pending',
           error_message = NULL,
           attempts = 0,
           started_at = NULL,
           completed_at = NULL,
           updated_at = ?
       WHERE job_id = ? AND status = 'failed'`,
    )
    .run(nowIso(), jobId);
  return Number(result.changes);
}

export function countStepsByStatus(jobId: string, status: JobStepStatus): number {
  const row = getDatabase()
    .prepare('SELECT COUNT(*) AS count FROM job_steps WHERE job_id = ? AND status = ?')
    .get(jobId, status) as unknown as { count: number };
  return Number(row.count);
}

export function countSteps(jobId: string): number {
  const row = getDatabase()
    .prepare('SELECT COUNT(*) AS count FROM job_steps WHERE job_id = ?')
    .get(jobId) as unknown as { count: number };
  return Number(row.count);
}

export function deleteJobSteps(jobId: string): number {
  const result = getDatabase().prepare('DELETE FROM job_steps WHERE job_id = ?').run(jobId);
  return Number(result.changes);
}
