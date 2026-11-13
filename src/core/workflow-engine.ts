import { env } from '../config/env.js';
import {
  addArtifact,
  getCompletedStepOutputs,
  getJob,
  listSteps,
  updateJob,
  upsertStep,
} from '../database/repositories.js';
import { logger } from '../logger.js';
import { getPipeline } from '../pipelines/registry.js';
import type { JobStatus, StepName } from './types.js';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function progressForStep(index: number, total: number): number {
  return Math.min(99, Math.round(((index + 1) / total) * 100));
}

export class WorkflowEngine {
  async runJob(jobId: string): Promise<void> {
    const job = getJob(jobId);
    if (!job) {
      throw new Error(`Job not found: ${jobId}`);
    }
    if (job.status === 'cancelled' || job.status === 'completed') {
      return;
    }

    const pipeline = getPipeline(job.pipeline_id);
    const previousOutputs = getCompletedStepOutputs(jobId);
    const completed = new Set(
      listSteps(jobId)
        .filter((s) => s.status === 'completed')
        .map((s) => s.step_name),
    );

    updateJob(jobId, { status: 'running', error: null });

    for (const [index, step] of pipeline.steps.entries()) {
      const latest = getJob(jobId);
      if (!latest || latest.status === 'cancelled') {
        logger.info({ jobId }, 'Job cancelled; stopping workflow');
        return;
      }

      if (completed.has(step)) {
        continue;
      }

      if (step === 'awaiting_approval') {
        updateJob(jobId, {
          status: 'awaiting_approval',
          current_step: step,
          progress: progressForStep(index, pipeline.steps.length),
        });
      } else if (step === 'export') {
        updateJob(jobId, {
          status: 'exporting',
          current_step: step,
        });
      } else {
        updateJob(jobId, {
          status: 'running',
          current_step: step,
        });
      }

      let attempt = 0;
      let lastError: unknown;

      while (attempt <= env.MAX_STEP_RETRIES) {
        attempt += 1;
        upsertStep({
          jobId,
          stepName: step,
          status: 'running',
          attempts: attempt,
          started: true,
          inputJson: { topic: job.topic, previousOutputs },
        });

        try {
          const result = await pipeline.runStep(
            {
              jobId,
              pipelineId: job.pipeline_id,
              topic: job.topic,
              step,
              previousOutputs,
              attempt,
            },
            step,
          );

          // Special gate: awaiting_approval without an approval record pauses the job.
          if (step === 'awaiting_approval') {
            const output = result.output as { status?: string };
            if (output.status === 'awaiting_approval') {
              upsertStep({
                jobId,
                stepName: step,
                status: 'completed',
                outputJson: result.output,
                attempts: attempt,
                finished: true,
              });
              previousOutputs[step] = result.output;
              updateJob(jobId, {
                status: 'awaiting_approval',
                current_step: step,
                progress: result.progress ?? progressForStep(index, pipeline.steps.length),
                error: null,
              });
              logger.info({ jobId }, 'Job waiting for manual approval');
              return;
            }
          }

          upsertStep({
            jobId,
            stepName: step,
            status: 'completed',
            outputJson: result.output,
            attempts: attempt,
            finished: true,
          });
          previousOutputs[step] = result.output;

          for (const artifact of result.artifactPaths ?? []) {
            addArtifact({
              jobId,
              kind: artifact.kind,
              path: artifact.path,
              ...(artifact.metadata ? { metadata: artifact.metadata } : {}),
            });
          }

          updateJob(jobId, {
            progress: result.progress ?? progressForStep(index, pipeline.steps.length),
            current_step: step,
            error: null,
          });

          lastError = undefined;
          break;
        } catch (error) {
          lastError = error;
          const message = error instanceof Error ? error.message : String(error);
          logger.warn({ jobId, step, attempt, err: message }, 'Step failed; may retry');
          upsertStep({
            jobId,
            stepName: step,
            status: 'failed',
            outputJson: { error: message },
            attempts: attempt,
            finished: true,
          });
          if (attempt <= env.MAX_STEP_RETRIES) {
            await sleep(250 * 2 ** (attempt - 1));
          }
        }
      }

      if (lastError) {
        const message = lastError instanceof Error ? lastError.message : String(lastError);
        updateJob(jobId, {
          status: 'failed',
          error: message,
          current_step: step as StepName,
        });
        throw lastError;
      }
    }

    updateJob(jobId, {
      status: 'completed' satisfies JobStatus,
      progress: 100,
      current_step: null,
      error: null,
    });
    logger.info({ jobId }, 'Job completed');
  }
}

export const workflowEngine = new WorkflowEngine();
