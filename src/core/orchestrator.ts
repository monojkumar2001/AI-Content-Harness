import { randomUUID } from 'node:crypto';
import {
  createJob,
  getJob,
  listArtifacts,
  listJobs,
  listSteps,
  updateJob,
  type JobRow,
} from '../database/repositories.js';
import { logger } from '../logger.js';
import { getPipeline, isPipelineId } from '../pipelines/registry.js';
import { storageService } from '../storage/service.js';
import type { PipelineId } from './types.js';
import { workflowEngine } from './workflow-engine.js';

export class Orchestrator {
  async createAndEnqueue(input: { topic: string; pipelineId: string }): Promise<JobRow> {
    if (!isPipelineId(input.pipelineId)) {
      throw new Error(`Unknown pipelineId: ${input.pipelineId}`);
    }
    const topic = input.topic.trim();
    if (!topic) {
      throw new Error('Topic is required');
    }

    // Ensure pipeline exists
    getPipeline(input.pipelineId);

    const id = randomUUID();
    await storageService.ensureJobDirs(id);
    const job = createJob({ id, pipelineId: input.pipelineId, topic });
    logger.info({ jobId: id, pipelineId: input.pipelineId, topic }, 'Job created');
    return job;
  }

  getJobDetail(jobId: string) {
    const job = getJob(jobId);
    if (!job) {
      return null;
    }
    return {
      job,
      steps: listSteps(jobId),
      artifacts: listArtifacts(jobId),
    };
  }

  list() {
    return listJobs();
  }

  cancel(jobId: string): JobRow {
    const job = getJob(jobId);
    if (!job) {
      throw new Error(`Job not found: ${jobId}`);
    }
    if (job.status === 'completed' || job.status === 'cancelled') {
      return job;
    }
    return updateJob(jobId, { status: 'cancelled', error: 'Cancelled by user' });
  }

  resume(jobId: string): JobRow {
    const job = getJob(jobId);
    if (!job) {
      throw new Error(`Job not found: ${jobId}`);
    }
    if (job.status === 'completed' || job.status === 'cancelled') {
      throw new Error(`Cannot resume job in status ${job.status}`);
    }
    // Move back to queued/paused so worker can pick it up; completed steps are skipped.
    return updateJob(jobId, {
      status: job.status === 'awaiting_approval' ? 'awaiting_approval' : 'queued',
      error: null,
    });
  }

  async processJob(jobId: string): Promise<void> {
    await workflowEngine.runJob(jobId);
  }

  async approve(jobId: string, approvedBy: string, notes?: string): Promise<JobRow> {
    const job = getJob(jobId);
    if (!job) {
      throw new Error(`Job not found: ${jobId}`);
    }
    if (job.status !== 'awaiting_approval') {
      throw new Error(`Job is not awaiting approval (status=${job.status})`);
    }

    const { createApproval, upsertStep } = await import('../database/repositories.js');
    createApproval({
      jobId,
      approvedBy,
      ...(notes !== undefined ? { notes } : {}),
    });

    // Reset approval gate so the worker re-enters the step as approved, then export.
    upsertStep({
      jobId,
      stepName: 'awaiting_approval',
      status: 'pending',
      clearOutput: true,
    });

    const resumed = updateJob(jobId, { status: 'queued', error: null });
    logger.info({ jobId, approvedBy }, 'Job approved; queued for export');
    return resumed;
  }
}

export const orchestrator = new Orchestrator();

export function assertPipelineId(value: string): PipelineId {
  if (!isPipelineId(value)) {
    throw new Error(`Unknown pipelineId: ${value}`);
  }
  return value;
}
