import { AppError } from '../../core/errors/AppError.js';
import { getJobById } from '../../database/repositories/job.repository.js';
import {
  createLog,
  getLogsByJob,
  type CreateWorkflowLogInput,
} from '../../database/repositories/workflow-log.repository.js';
import type { WorkflowLogRow } from '../../database/types.js';
import { assertUuid } from '../../utils/ids.js';
import { parseJson } from '../../utils/json.js';

export function serializeWorkflowLog(row: WorkflowLogRow) {
  return {
    id: row.id,
    jobId: row.job_id,
    stepName: row.step_name,
    level: row.level,
    message: row.message,
    metadata: row.metadata
      ? parseJson<Record<string, unknown>>(row.metadata, {})
      : null,
    createdAt: row.created_at,
  };
}

export class WorkflowLogService {
  create(input: CreateWorkflowLogInput) {
    assertUuid(input.jobId, 'jobId');
    const job = getJobById(input.jobId);
    if (!job) {
      throw new AppError(404, 'Job not found', { code: 'JOB_NOT_FOUND' });
    }
    return serializeWorkflowLog(createLog(input));
  }

  listByJob(jobId: string) {
    assertUuid(jobId, 'jobId');
    const job = getJobById(jobId);
    if (!job) {
      throw new AppError(404, 'Job not found', { code: 'JOB_NOT_FOUND' });
    }
    return getLogsByJob(jobId).map(serializeWorkflowLog);
  }
}

export const workflowLogService = new WorkflowLogService();
