import { env } from '../../config/env.js';
import {
  getJobStepByName,
  getJobStepsByJob,
  updateJobStep,
} from '../../database/repositories/job-step.repository.js';
import { createLog } from '../../database/repositories/workflow-log.repository.js';
import { parseJson } from '../../utils/json.js';
import { logger } from '../../utils/logger.js';
import type { WorkflowContext, WorkflowStepDefinition } from '../types/workflow.types.js';

export interface StepExecutionResult {
  status: 'completed' | 'failed';
  output?: Record<string, unknown>;
  errorMessage?: string;
  attempts: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function collectCompletedOutputs(
  jobId: string,
): Record<string, Record<string, unknown>> {
  const outputs: Record<string, Record<string, unknown>> = {};
  for (const step of getJobStepsByJob(jobId)) {
    if (step.status === 'completed' && step.output_data) {
      outputs[step.step_name] = parseJson<Record<string, unknown>>(step.output_data, {});
    }
  }
  return outputs;
}

export async function executeStepWithRetries(
  jobId: string,
  step: WorkflowStepDefinition,
  buildContext: (attempt: number) => WorkflowContext,
  options?: { retryDelayMs?: number },
): Promise<StepExecutionResult> {
  const row = getJobStepByName(jobId, step.name);
  if (!row) {
    throw new Error(`Missing job step row for ${step.name}`);
  }

  const maxAttempts = step.maxAttempts ?? row.max_attempts ?? Math.max(1, env.MAX_STEP_RETRIES);
  let attempt = row.attempts;
  let lastError = 'Unknown step failure';
  const retryDelayMs = options?.retryDelayMs ?? 0;

  while (attempt < maxAttempts) {
    attempt += 1;
    const startedAt = new Date().toISOString();
    updateJobStep(row.id, {
      status: 'processing',
      attempts: attempt,
      startedAt,
      completedAt: null,
      errorMessage: null,
    });

    createLog({
      jobId,
      stepName: step.name,
      level: 'info',
      message: 'step_started',
      metadata: { attempt, maxAttempts },
    });

    try {
      const context = buildContext(attempt);
      const inputPayload = {
        ...context.inputData,
        previousOutputs: context.previousOutputs,
      };
      step.validate?.(inputPayload);

      updateJobStep(row.id, {
        inputData: {
          jobInput: context.inputData,
          previousOutputs: context.previousOutputs,
        },
      });

      const result = await step.execute(context);
      const output = result.output ?? {};

      updateJobStep(row.id, {
        status: 'completed',
        outputData: output,
        errorMessage: null,
        attempts: attempt,
        completedAt: new Date().toISOString(),
      });

      createLog({
        jobId,
        stepName: step.name,
        level: 'info',
        message: 'step_completed',
        metadata: { attempt, outputKeys: Object.keys(output) },
      });

      return { status: 'completed', output, attempts: attempt };
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      logger.warn({ jobId, step: step.name, attempt, err: lastError }, 'Workflow step failed');

      updateJobStep(row.id, {
        status: 'failed',
        errorMessage: lastError,
        attempts: attempt,
        completedAt: new Date().toISOString(),
      });

      createLog({
        jobId,
        stepName: step.name,
        level: 'error',
        message: 'step_failed',
        metadata: { attempt, maxAttempts, error: lastError },
      });

      if (attempt < maxAttempts) {
        createLog({
          jobId,
          stepName: step.name,
          level: 'warn',
          message: 'step_retrying',
          metadata: { nextAttempt: attempt + 1, maxAttempts },
        });
        if (retryDelayMs > 0) {
          await sleep(Math.min(retryDelayMs * 2 ** (attempt - 1), 1000));
        }
      }
    }
  }

  return { status: 'failed', errorMessage: lastError, attempts: attempt };
}
