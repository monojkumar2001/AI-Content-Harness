import { env } from '../../config/env.js';
import { AppError } from '../../core/errors/AppError.js';
import { getJobById } from '../../database/repositories/job.repository.js';
import {
  createJobStep,
  getJobStepsByJob,
} from '../../database/repositories/job-step.repository.js';
import { createLog } from '../../database/repositories/workflow-log.repository.js';
import { getWorkflowPipeline } from './workflow-registry.js';
import { runWorkflowForJob } from './workflow-runner.js';

export function initializeJobSteps(jobId: string): void {
  const job = getJobById(jobId);
  if (!job) {
    throw new AppError(404, 'Job not found', { code: 'JOB_NOT_FOUND' });
  }

  const pipeline = getWorkflowPipeline(job.pipeline_type);
  const existing = getJobStepsByJob(jobId);
  if (existing.length === 0) {
    for (const [index, step] of pipeline.steps.entries()) {
      createJobStep({
        jobId,
        stepName: step.name,
        stepOrder: index + 1,
        maxAttempts: step.maxAttempts ?? Math.max(1, env.MAX_STEP_RETRIES),
      });
    }
    return;
  }

  // Safe migration: append any newly introduced pipeline steps (e.g. Phase 5/6)
  // without rewriting completed history for already-persisted jobs.
  // Use max(step_order)+1 to avoid UNIQUE(job_id, step_order) collisions when
  // a new step is inserted mid-pipeline relative to older jobs.
  const existingNames = new Set(existing.map((row) => row.step_name));
  let nextOrder = existing.reduce((max, row) => Math.max(max, row.step_order), 0);
  for (const step of pipeline.steps) {
    if (existingNames.has(step.name)) {
      continue;
    }
    nextOrder += 1;
    createJobStep({
      jobId,
      stepName: step.name,
      stepOrder: nextOrder,
      maxAttempts: step.maxAttempts ?? Math.max(1, env.MAX_STEP_RETRIES),
    });
  }
}

export class WorkflowEngine {
  initializeSteps(jobId: string): void {
    initializeJobSteps(jobId);
  }

  async execute(jobId: string, options?: { retryDelayMs?: number }): Promise<void> {
    initializeJobSteps(jobId);
    createLog({
      jobId,
      stepName: 'workflow',
      level: 'info',
      message: 'job_resumed',
      metadata: { reason: 'engine_execute' },
    });
    await runWorkflowForJob(jobId, options);
  }
}

export const workflowEngine = new WorkflowEngine();
