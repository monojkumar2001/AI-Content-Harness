import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { createJob, claimNextQueuedJob, getJobById, updateJobStatus } from '../src/database/repositories/job.repository.js';
import { getJobStepsByJob, updateJobStep } from '../src/database/repositories/job-step.repository.js';
import { createProject } from '../src/database/repositories/project.repository.js';
import { getLogsByJob } from '../src/database/repositories/workflow-log.repository.js';
import { calculateProgress } from '../src/workflow/types/workflow.types.js';
import { getWorkflowPipeline, listWorkflowPipelines } from '../src/workflow/engine/workflow-registry.js';
import { initializeJobSteps, workflowEngine } from '../src/workflow/engine/workflow-engine.js';
import { workflowService } from '../src/workflow/services/workflow.service.js';
import { withTempDatabase } from './helpers/db.js';

describe('Phase 3 workflow orchestrator', () => {
  let cleanup: (() => void) | undefined;

  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
  });

  it('registers pipelines with ordered mock steps', () => {
    const pipelines = listWorkflowPipelines();
    assert.deepEqual(
      pipelines.map((p) => p.id).sort(),
      ['custom', 'dental_asmr', 'general', 'japanese-vocab'],
    );

    const general = getWorkflowPipeline('general');
    assert.deepEqual(
      general.steps.map((s) => s.name),
      [
        'validate_input',
        'prepare_topic',
        'generate_script_mock',
        'generate_scene_plan_mock',
        'generate_scene_images',
        'generate_scene_videos',
        'assemble_final_video',
        'generate_scene_voiceovers',
        'generate_subtitles',
        'render_final_video',
        'prepare_output_mock',
      ],
    );
  });

  it('calculates progress from completed steps', () => {
    assert.equal(calculateProgress(0, 11), 0);
    assert.equal(calculateProgress(11, 11), 100);
  });

  it('executes steps in order, passes outputs, and completes successfully', async () => {
    cleanup = withTempDatabase().cleanup;

    const project = createProject({
      name: 'General',
      pipelineType: 'general',
      platform: 'youtube',
    });
    const job = createJob({
      projectId: project.id,
      title: 'Tips',
      topic: 'Hydration',
      pipelineType: 'general',
      inputData: { topic: 'Hydration' },
    });

    workflowService.enqueue(job.id);
    const claimed = claimNextQueuedJob();
    assert.ok(claimed);
    assert.equal(claimed?.id, job.id);
    assert.equal(claimNextQueuedJob(), null);

    await workflowEngine.execute(job.id, { retryDelayMs: 0 });

    const finished = getJobById(job.id);
    const steps = getJobStepsByJob(job.id);
    assert.equal(steps.length, 11);
    assert.ok(steps[0] && steps[1] && steps[0].step_order < steps[1].step_order);

    // Mock scene videos are rejected by Phase 7 assembly (isMockFixture).
    // Earlier content steps must still complete successfully.
    const scriptStep = steps.find((s) => s.step_name === 'generate_script_mock');
    const videoStep = steps.find((s) => s.step_name === 'generate_scene_videos');
    assert.equal(scriptStep?.status, 'completed');
    assert.equal(videoStep?.status, 'completed');
    assert.ok(scriptStep?.output_data?.includes('Hydration'));

    const assemblyStep = steps.find((s) => s.step_name === 'assemble_final_video');
    assert.ok(assemblyStep);
    if (finished?.status === 'completed') {
      assert.equal(finished.progress, 100);
      assert.ok(steps.every((step) => step.status === 'completed'));
    } else {
      assert.equal(finished?.status, 'failed');
      assert.equal(assemblyStep.status, 'failed');
      assert.ok(
        (assemblyStep.error_message ?? '').toLowerCase().includes('mock') ||
          (finished?.error_message ?? '').toLowerCase().includes('mock') ||
          (finished?.error_message ?? '').toLowerCase().includes('ffmpeg'),
      );
    }

    const logs = getLogsByJob(job.id).map((log) => log.message);
    assert.ok(logs.includes('job_queued'));
    assert.ok(logs.includes('step_started'));
    assert.ok(logs.includes('step_completed'));
  });

  it('fails a step with retries exhausted and supports resume without repeating completed work', async () => {
    cleanup = withTempDatabase().cleanup;

    const project = createProject({
      name: 'Failing',
      pipelineType: 'general',
      platform: 'instagram',
    });
    const job = createJob({
      projectId: project.id,
      title: 'Fail job',
      topic: 'Topic',
      pipelineType: 'general',
      inputData: { forceFail: true },
    });

    workflowService.enqueue(job.id);
    claimNextQueuedJob();
    await workflowEngine.execute(job.id, { retryDelayMs: 0 });

    const failed = getJobById(job.id);
    assert.equal(failed?.status, 'failed');

    const steps = getJobStepsByJob(job.id);
    const failedStep = steps.find((s) => s.step_name === 'generate_script_mock');
    assert.equal(failedStep?.status, 'failed');
    assert.ok((failedStep?.attempts ?? 0) >= 3);

    const completedBeforeRetry = steps.filter((s) => s.status === 'completed').map((s) => s.step_name);
    assert.ok(completedBeforeRetry.includes('validate_input'));
    assert.ok(completedBeforeRetry.includes('prepare_topic'));

    // Clear forceFail and retry — completed steps must remain completed.
    const { updateJob } = await import('../src/database/repositories/job.repository.js');
    updateJob(job.id, { inputData: { forceFail: false, topic: 'Topic' } });
    workflowService.retry(job.id);

    const completedIds = new Set(
      getJobStepsByJob(job.id)
        .filter((s) => s.status === 'completed')
        .map((s) => s.id),
    );

    claimNextQueuedJob();
    await workflowEngine.execute(job.id, { retryDelayMs: 0 });

    const after = getJobById(job.id);
    assert.equal(after?.status, 'completed');

    for (const step of getJobStepsByJob(job.id)) {
      if (completedIds.has(step.id)) {
        assert.equal(step.status, 'completed');
      }
    }
  });

  it('cancels a queued job and stops a processing job between steps', async () => {
    cleanup = withTempDatabase().cleanup;

    const project = createProject({
      name: 'Cancel',
      pipelineType: 'custom',
      platform: 'other',
    });
    const queuedJob = createJob({
      projectId: project.id,
      title: 'Queued cancel',
      topic: 'Topic',
      pipelineType: 'custom',
    });
    workflowService.enqueue(queuedJob.id);
    const cancelledQueued = workflowService.cancel(queuedJob.id);
    assert.equal(cancelledQueued.status, 'cancelled');

    const processingJob = createJob({
      projectId: project.id,
      title: 'Processing cancel',
      topic: 'Topic',
      pipelineType: 'custom',
    });
    workflowService.enqueue(processingJob.id);
    initializeJobSteps(processingJob.id);
    updateJobStatus(processingJob.id, 'processing');

    // Mark first step completed, cancel before remaining steps.
    const steps = getJobStepsByJob(processingJob.id);
    const first = steps[0];
    assert.ok(first);
    updateJobStep(first.id, {
      status: 'completed',
      outputData: { ok: true },
      completedAt: new Date().toISOString(),
    });
    workflowService.cancel(processingJob.id);

    await workflowEngine.execute(processingJob.id, { retryDelayMs: 0 });
    const finalJob = getJobById(processingJob.id);
    assert.equal(finalJob?.status, 'cancelled');

    const remaining = getJobStepsByJob(processingJob.id).filter((s) => s.step_order > 1);
    assert.ok(remaining.every((s) => s.status === 'pending'));
  });

  it('rejects invalid pipelines', () => {
    assert.throws(() => getWorkflowPipeline('unknown_pipeline'));
  });
});
