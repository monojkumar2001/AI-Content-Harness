import { getJobById, updateJobStatus } from '../../database/repositories/job.repository.js';
import {
  countSteps,
  getJobStepsByJob,
} from '../../database/repositories/job-step.repository.js';
import { getProjectById } from '../../database/repositories/project.repository.js';
import { createLog } from '../../database/repositories/workflow-log.repository.js';
import { logger } from '../../utils/logger.js';
import { calculateProgress } from '../types/workflow.types.js';
import { buildWorkflowContext } from './workflow-context.js';
import { getWorkflowPipeline } from './workflow-registry.js';
import { collectCompletedOutputs, executeStepWithRetries } from './step-executor.js';

export interface RunWorkflowOptions {
  retryDelayMs?: number;
}

export async function runWorkflowForJob(
  jobId: string,
  options?: RunWorkflowOptions,
): Promise<void> {
  const job = getJobById(jobId);
  if (!job) {
    throw new Error(`Job not found: ${jobId}`);
  }

  const project = getProjectById(job.project_id);
  if (!project) {
    throw new Error(`Project not found for job: ${jobId}`);
  }

  if (job.status === 'cancelled') {
    createLog({
      jobId,
      stepName: 'workflow',
      level: 'warn',
      message: 'job_cancelled',
      metadata: { reason: 'already_cancelled' },
    });
    return;
  }

  const pipeline = getWorkflowPipeline(job.pipeline_type);
  const totalSteps = countSteps(jobId) || pipeline.steps.length;
  const previousOutputs = collectCompletedOutputs(jobId);

  createLog({
    jobId,
    stepName: 'workflow',
    level: 'info',
    message: 'job_started',
    metadata: { pipelineType: job.pipeline_type, totalSteps },
  });

  for (const [index, step] of pipeline.steps.entries()) {
    const latestJob = getJobById(jobId);
    if (!latestJob) {
      return;
    }
    if (latestJob.status === 'cancelled') {
      createLog({
        jobId,
        stepName: 'workflow',
        level: 'warn',
        message: 'job_cancelled',
        metadata: { stoppedBeforeStep: step.name },
      });
      return;
    }

    const steps = getJobStepsByJob(jobId);
    const stepRow = steps.find((row) => row.step_name === step.name);
    if (!stepRow) {
      throw new Error(`Step row missing for ${step.name}`);
    }

    if (stepRow.status === 'completed') {
      continue;
    }

    const completedBefore = steps.filter((row) => row.status === 'completed').length;

    const result = await executeStepWithRetries(
      jobId,
      step,
      () =>
        buildWorkflowContext({
          job: getJobById(jobId) ?? job,
          project,
          previousOutputs,
          currentStepName: step.name,
          stepOrder: index + 1,
          totalSteps,
          completedSteps: completedBefore,
          cancellationRequested: getJobById(jobId)?.status === 'cancelled',
        }),
      { retryDelayMs: options?.retryDelayMs ?? 0 },
    );

    if (result.status === 'failed') {
      const failedProgress = calculateProgress(completedBefore, totalSteps);
      updateJobStatus(jobId, 'failed', {
        progress: failedProgress,
        errorMessage: result.errorMessage ?? `Step failed: ${step.name}`,
      });
      createLog({
        jobId,
        stepName: 'workflow',
        level: 'error',
        message: 'job_failed',
        metadata: { step: step.name, error: result.errorMessage },
      });
      return;
    }

    if (result.output) {
      previousOutputs[step.name] = result.output;
    }

    const completedAfter = completedBefore + 1;
    const progress = calculateProgress(completedAfter, totalSteps);
    const latestAfterStep = getJobById(jobId);
    if (latestAfterStep?.status === 'cancelled') {
      createLog({
        jobId,
        stepName: 'workflow',
        level: 'warn',
        message: 'job_cancelled',
        metadata: { stoppedAfterStep: step.name, progress },
      });
      return;
    }

    updateJobStatus(jobId, 'processing', { progress });
  }

  const finalOutputs = collectCompletedOutputs(jobId);
  updateJobStatus(jobId, 'completed', {
    progress: 100,
    outputData: {
      pipelineType: job.pipeline_type,
      steps: finalOutputs,
    },
    errorMessage: null,
  });

  createLog({
    jobId,
    stepName: 'workflow',
    level: 'info',
    message: 'job_completed',
    metadata: { progress: 100, stepCount: Object.keys(finalOutputs).length },
  });

  logger.info({ jobId }, 'Workflow completed');
}
