import type {
  ArtifactKind,
  JobStatus,
  PipelineId,
  StepName,
  StepStatus,
} from '../core/types.js';
import { getDb } from './client.js';

export interface JobRow {
  id: string;
  pipeline_id: PipelineId;
  topic: string;
  status: JobStatus;
  progress: number;
  current_step: StepName | null;
  attempt: number;
  error: string | null;
  created_at: string;
  updated_at: string;
}

export interface JobStepRow {
  id: number;
  job_id: string;
  step_name: StepName;
  status: StepStatus;
  input_json: string | null;
  output_json: string | null;
  attempts: number;
  started_at: string | null;
  finished_at: string | null;
}

export interface JobArtifactRow {
  id: number;
  job_id: string;
  kind: ArtifactKind;
  path: string;
  metadata_json: string | null;
  created_at: string;
}

export interface ApprovalRow {
  id: number;
  job_id: string;
  approved_by: string;
  approved_at: string;
  notes: string | null;
}

function nowIso(): string {
  return new Date().toISOString();
}

export function createJob(input: {
  id: string;
  pipelineId: PipelineId;
  topic: string;
}): JobRow {
  const ts = nowIso();
  getDb()
    .prepare(
      `INSERT INTO jobs (id, pipeline_id, topic, status, progress, current_step, attempt, error, created_at, updated_at)
       VALUES (@id, @pipeline_id, @topic, 'queued', 0, NULL, 0, NULL, @created_at, @updated_at)`,
    )
    .run({
      id: input.id,
      pipeline_id: input.pipelineId,
      topic: input.topic,
      created_at: ts,
      updated_at: ts,
    });
  const job = getJob(input.id);
  if (!job) {
    throw new Error('Failed to create job');
  }
  return job;
}

export function getJob(id: string): JobRow | null {
  const row = getDb().prepare('SELECT * FROM jobs WHERE id = ?').get(id) as unknown as
    | JobRow
    | undefined;
  return row ?? null;
}

export function listJobs(limit = 50): JobRow[] {
  return getDb()
    .prepare('SELECT * FROM jobs ORDER BY created_at DESC LIMIT ?')
    .all(limit) as unknown as JobRow[];
}

export function updateJob(
  id: string,
  patch: Partial<{
    status: JobStatus;
    progress: number;
    current_step: StepName | null;
    attempt: number;
    error: string | null;
  }>,
): JobRow {
  const current = getJob(id);
  if (!current) {
    throw new Error(`Job not found: ${id}`);
  }

  const next = {
    status: patch.status ?? current.status,
    progress: patch.progress ?? current.progress,
    current_step: patch.current_step === undefined ? current.current_step : patch.current_step,
    attempt: patch.attempt ?? current.attempt,
    error: patch.error === undefined ? current.error : patch.error,
    updated_at: nowIso(),
    id,
  };

  getDb()
    .prepare(
      `UPDATE jobs
       SET status = @status,
           progress = @progress,
           current_step = @current_step,
           attempt = @attempt,
           error = @error,
           updated_at = @updated_at
       WHERE id = @id`,
    )
    .run(next);

  const job = getJob(id);
  if (!job) {
    throw new Error(`Job missing after update: ${id}`);
  }
  return job;
}

export function claimNextQueuedJob(): JobRow | null {
  const db = getDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    const row = db
      .prepare(
        `SELECT * FROM jobs
         WHERE status IN ('queued', 'paused')
         ORDER BY created_at ASC
         LIMIT 1`,
      )
      .get() as unknown as JobRow | undefined;
    if (!row) {
      db.exec('COMMIT');
      return null;
    }
    const claimed = updateJob(row.id, { status: 'running', error: null });
    db.exec('COMMIT');
    return claimed;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function upsertStep(input: {
  jobId: string;
  stepName: StepName;
  status: StepStatus;
  inputJson?: unknown;
  outputJson?: unknown;
  clearOutput?: boolean;
  attempts?: number;
  started?: boolean;
  finished?: boolean;
}): JobStepRow {
  const existing = getDb()
    .prepare('SELECT * FROM job_steps WHERE job_id = ? AND step_name = ?')
    .get(input.jobId, input.stepName) as unknown as JobStepRow | undefined;

  const startedAt = input.started ? nowIso() : (existing?.started_at ?? null);
  const finishedAt = input.finished
    ? nowIso()
    : input.status === 'running' || input.status === 'pending'
      ? null
      : (existing?.finished_at ?? null);

  const inputJson =
    input.inputJson === undefined ? null : JSON.stringify(input.inputJson);
  const outputJson = input.clearOutput
    ? null
    : input.outputJson === undefined
      ? null
      : JSON.stringify(input.outputJson);

  if (!existing) {
    getDb()
      .prepare(
        `INSERT INTO job_steps (job_id, step_name, status, input_json, output_json, attempts, started_at, finished_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.jobId,
        input.stepName,
        input.status,
        inputJson,
        outputJson,
        input.attempts ?? 0,
        startedAt,
        finishedAt,
      );
  } else {
    const nextOutput = input.clearOutput
      ? null
      : input.outputJson === undefined
        ? existing.output_json
        : outputJson;
    const nextInput =
      input.inputJson === undefined ? existing.input_json : inputJson;

    getDb()
      .prepare(
        `UPDATE job_steps
         SET status = ?,
             input_json = ?,
             output_json = ?,
             attempts = ?,
             started_at = COALESCE(?, started_at),
             finished_at = ?
         WHERE job_id = ? AND step_name = ?`,
      )
      .run(
        input.status,
        nextInput,
        nextOutput,
        input.attempts ?? existing.attempts,
        startedAt,
        finishedAt,
        input.jobId,
        input.stepName,
      );
  }

  const row = getDb()
    .prepare('SELECT * FROM job_steps WHERE job_id = ? AND step_name = ?')
    .get(input.jobId, input.stepName) as unknown as JobStepRow | undefined;
  if (!row) {
    throw new Error('Failed to upsert job step');
  }
  return row;
}

export function listSteps(jobId: string): JobStepRow[] {
  return getDb()
    .prepare('SELECT * FROM job_steps WHERE job_id = ? ORDER BY id ASC')
    .all(jobId) as unknown as JobStepRow[];
}

export function getCompletedStepOutputs(jobId: string): Partial<Record<StepName, unknown>> {
  const outputs: Partial<Record<StepName, unknown>> = {};
  for (const step of listSteps(jobId)) {
    if (step.status === 'completed' && step.output_json) {
      outputs[step.step_name] = JSON.parse(step.output_json) as unknown;
    }
  }
  return outputs;
}

export function addArtifact(input: {
  jobId: string;
  kind: ArtifactKind;
  path: string;
  metadata?: Record<string, unknown>;
}): JobArtifactRow {
  const info = getDb()
    .prepare(
      `INSERT INTO job_artifacts (job_id, kind, path, metadata_json, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(
      input.jobId,
      input.kind,
      input.path,
      input.metadata ? JSON.stringify(input.metadata) : null,
      nowIso(),
    );

  const row = getDb()
    .prepare('SELECT * FROM job_artifacts WHERE id = ?')
    .get(Number(info.lastInsertRowid)) as unknown as JobArtifactRow | undefined;
  if (!row) {
    throw new Error('Failed to insert artifact');
  }
  return row;
}

export function listArtifacts(jobId: string): JobArtifactRow[] {
  return getDb()
    .prepare('SELECT * FROM job_artifacts WHERE job_id = ? ORDER BY id ASC')
    .all(jobId) as unknown as JobArtifactRow[];
}

export function createApproval(input: {
  jobId: string;
  approvedBy: string;
  notes?: string;
}): ApprovalRow {
  getDb()
    .prepare(
      `INSERT INTO approvals (job_id, approved_by, approved_at, notes)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(job_id) DO UPDATE SET
         approved_by = excluded.approved_by,
         approved_at = excluded.approved_at,
         notes = excluded.notes`,
    )
    .run(input.jobId, input.approvedBy, nowIso(), input.notes ?? null);

  const row = getDb()
    .prepare('SELECT * FROM approvals WHERE job_id = ?')
    .get(input.jobId) as unknown as ApprovalRow | undefined;
  if (!row) {
    throw new Error('Failed to create approval');
  }
  return row;
}

export function getApproval(jobId: string): ApprovalRow | null {
  const row = getDb()
    .prepare('SELECT * FROM approvals WHERE job_id = ?')
    .get(jobId) as unknown as ApprovalRow | undefined;
  return row ?? null;
}

export function recoverInterruptedJobs(): number {
  const result = getDb()
    .prepare(
      `UPDATE jobs
       SET status = 'paused', updated_at = ?
       WHERE status IN ('running', 'exporting')`,
    )
    .run(nowIso());
  return Number(result.changes);
}
