import { AppError } from '../../core/errors/AppError.js';
import { getJobById, updateJobStatus } from '../../database/repositories/job.repository.js';
import {
  getJobStepsByJob,
  resetFailedStepsForRetry,
} from '../../database/repositories/job-step.repository.js';
import { createLog } from '../../database/repositories/workflow-log.repository.js';
import { assertUuid } from '../../utils/ids.js';
import { parseJson } from '../../utils/json.js';
import { assertJobStatusTransition } from '../../modules/jobs/job-status.js';
import { serializeJob } from '../../modules/jobs/job.serializer.js';
import { initializeJobSteps } from '../engine/workflow-engine.js';
import { getWorkflowPipeline, listWorkflowPipelines } from '../engine/workflow-registry.js';
import { calculateProgress } from '../types/workflow.types.js';

export function serializeJobStep(row: ReturnType<typeof getJobStepsByJob>[number]) {
  return {
    id: row.id,
    jobId: row.job_id,
    stepName: row.step_name,
    stepOrder: row.step_order,
    status: row.status,
    inputData: row.input_data
      ? parseJson<Record<string, unknown>>(row.input_data, {})
      : null,
    outputData: row.output_data
      ? parseJson<Record<string, unknown>>(row.output_data, {})
      : null,
    errorMessage: row.error_message,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class WorkflowService {
  listPipelines() {
    return listWorkflowPipelines().map((pipeline) => ({
      id: pipeline.id,
      name: pipeline.name,
      description: pipeline.description,
      steps: pipeline.steps.map((step) => step.name),
    }));
  }

  getSteps(jobId: string) {
    assertUuid(jobId, 'jobId');
    const job = getJobById(jobId);
    if (!job) {
      throw new AppError(404, 'Job not found', { code: 'JOB_NOT_FOUND' });
    }
    return getJobStepsByJob(jobId).map(serializeJobStep);
  }

  getWorkflow(jobId: string) {
    assertUuid(jobId, 'jobId');
    const job = getJobById(jobId);
    if (!job) {
      throw new AppError(404, 'Job not found', { code: 'JOB_NOT_FOUND' });
    }

    const steps = getJobStepsByJob(jobId);
    const pipeline = getWorkflowPipeline(job.pipeline_type);
    const completedSteps = steps.filter((step) => step.status === 'completed').length;
    const totalSteps = steps.length || pipeline.steps.length;

    return {
      job: serializeJob(job),
      pipeline: {
        id: pipeline.id,
        name: pipeline.name,
        description: pipeline.description,
        steps: pipeline.steps.map((step) => step.name),
      },
      progress: {
        completedSteps,
        totalSteps,
        percent: job.status === 'completed' ? 100 : calculateProgress(completedSteps, totalSteps),
      },
      steps: steps.map(serializeJobStep),
    };
  }

  enqueue(jobId: string) {
    assertUuid(jobId, 'jobId');
    const job = getJobById(jobId);
    if (!job) {
      throw new AppError(404, 'Job not found', { code: 'JOB_NOT_FOUND' });
    }

    initializeJobSteps(jobId);

    if (job.status === 'queued') {
      return serializeJob(job);
    }

    assertJobStatusTransition(job.status, 'queued');
    const updated = updateJobStatus(jobId, 'queued', {
      errorMessage: null,
      progress: job.progress,
    });
    if (!updated) {
      throw new AppError(404, 'Job not found', { code: 'JOB_NOT_FOUND' });
    }

    createLog({
      jobId,
      stepName: 'workflow',
      level: 'info',
      message: 'job_queued',
      metadata: { pipelineType: job.pipeline_type },
    });

    return serializeJob(updated);
  }

  cancel(jobId: string) {
    assertUuid(jobId, 'jobId');
    const job = getJobById(jobId);
    if (!job) {
      throw new AppError(404, 'Job not found', { code: 'JOB_NOT_FOUND' });
    }

    if (!['pending', 'queued', 'processing'].includes(job.status)) {
      throw new AppError(409, `Cannot cancel job in status ${job.status}`, {
        code: 'INVALID_JOB_STATUS_TRANSITION',
        details: { from: job.status, to: 'cancelled' },
      });
    }

    assertJobStatusTransition(job.status, 'cancelled');
    const updated = updateJobStatus(jobId, 'cancelled', {
      progress: job.progress,
      errorMessage: job.error_message,
    });
    if (!updated) {
      throw new AppError(404, 'Job not found', { code: 'JOB_NOT_FOUND' });
    }

    createLog({
      jobId,
      stepName: 'workflow',
      level: 'warn',
      message: 'job_cancelled',
      metadata: { previousStatus: job.status, progress: job.progress },
    });

    return serializeJob(updated);
  }

  retry(jobId: string) {
    assertUuid(jobId, 'jobId');
    const job = getJobById(jobId);
    if (!job) {
      throw new AppError(404, 'Job not found', { code: 'JOB_NOT_FOUND' });
    }
    if (job.status !== 'failed') {
      throw new AppError(409, 'Only failed jobs can be retried', {
        code: 'INVALID_JOB_STATUS_TRANSITION',
        details: { from: job.status, to: 'pending' },
      });
    }

    initializeJobSteps(jobId);
    resetFailedStepsForRetry(jobId);

    assertJobStatusTransition('failed', 'pending');
    updateJobStatus(jobId, 'pending', {
      errorMessage: null,
      progress: job.progress,
    });

    assertJobStatusTransition('pending', 'queued');
    const queued = updateJobStatus(jobId, 'queued', {
      errorMessage: null,
      progress: job.progress,
    });
    if (!queued) {
      throw new AppError(404, 'Job not found', { code: 'JOB_NOT_FOUND' });
    }

    createLog({
      jobId,
      stepName: 'workflow',
      level: 'info',
      message: 'job_queued',
      metadata: { reason: 'retry', preservedCompletedSteps: true },
    });

    return serializeJob(queued);
  }
}

export const workflowService = new WorkflowService();
