import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from '../connection.js';
import type { LogLevel, WorkflowLogRow } from '../types.js';
import { toJsonString } from '../../utils/json.js';

export interface CreateWorkflowLogInput {
  jobId: string;
  stepName: string;
  level: LogLevel;
  message: string;
  metadata?: Record<string, unknown> | null;
}

export function createLog(input: CreateWorkflowLogInput): WorkflowLogRow {
  const id = uuidv4();
  const createdAt = new Date().toISOString();
  getDatabase()
    .prepare(
      `INSERT INTO workflow_logs
        (id, job_id, step_name, level, message, metadata, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.jobId,
      input.stepName,
      input.level,
      input.message,
      input.metadata == null ? null : toJsonString(input.metadata),
      createdAt,
    );
  const log = getDatabase()
    .prepare('SELECT * FROM workflow_logs WHERE id = ?')
    .get(id) as unknown as WorkflowLogRow | undefined;
  if (!log) {
    throw new Error('Failed to create workflow log');
  }
  return log;
}

export function getLogsByJob(jobId: string): WorkflowLogRow[] {
  return getDatabase()
    .prepare('SELECT * FROM workflow_logs WHERE job_id = ? ORDER BY created_at ASC')
    .all(jobId) as unknown as WorkflowLogRow[];
}
