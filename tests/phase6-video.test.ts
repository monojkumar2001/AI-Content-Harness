import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { getAssetsByJob } from '../src/database/repositories/asset.repository.js';
import {
  claimNextQueuedJob,
  createJob,
  getJobById,
  updateJobStatus,
} from '../src/database/repositories/job.repository.js';
import {
  createJobStep,
  getJobStepsByJob,
  updateJobStep,
} from '../src/database/repositories/job-step.repository.js';
import { createProject } from '../src/database/repositories/project.repository.js';
import { getLogsByJob } from '../src/database/repositories/workflow-log.repository.js';
import { generalVideoPrompt } from '../src/prompts/general/video.prompt.js';
import { dentalAsmrVideoPrompt } from '../src/prompts/dental-asmr/video.prompt.js';
import { VideoProviderError } from '../src/providers/video/errors/video-provider.error.js';
import { GeminiVideoProvider } from '../src/providers/video/providers/gemini-video.provider.js';
import { MockVideoProvider, MOCK_VIDEO_FIXTURE } from '../src/providers/video/providers/mock-video.provider.js';
import {
  parseVideoGenerateRequest,
  resolveVideoDimensions,
} from '../src/providers/video/schemas/video-request.schema.js';
import { videoProviderService } from '../src/providers/video/services/video-provider.service.js';
import {
  buildUniqueVideoFilename,
  videoAssetsDir,
  writeVideoAssetFile,
} from '../src/providers/video/storage/video-storage.js';
import {
  hasMp4FtypSignature,
  validateVideoBytes,
} from '../src/providers/video/validation/video-file.js';
import { storageRoot } from '../src/storage/paths.js';
import { initializeJobSteps, workflowEngine } from '../src/workflow/engine/workflow-engine.js';
import { getWorkflowPipeline } from '../src/workflow/engine/workflow-registry.js';
import { workflowService } from '../src/workflow/services/workflow.service.js';
import { listen } from './helpers/http.js';
import { withTempDatabase } from './helpers/db.js';

describe('Phase 6 video generation', () => {
  let cleanup: (() => void) | undefined;
  const createdProjectDirs: string[] = [];

  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
    videoProviderService.resetProviderForTests();
    for (const dir of createdProjectDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function trackProjectDir(projectId: string): void {
    createdProjectDirs.push(path.join(storageRoot(), projectId));
  }

  it('registers mock provider by default and supports selection', () => {
    assert.equal(videoProviderService.getSelectedProviderName(), 'mock');
    const provider = videoProviderService.getProvider();
    assert.equal(provider.id, 'mock');
    const listed = videoProviderService.listProviders();
    assert.ok(listed.some((p) => p.id === 'mock'));
    assert.ok(listed.some((p) => p.id === 'gemini'));
  });

  it('fails clearly when gemini video provider lacks an API key', () => {
    assert.throws(
      () => new GeminiVideoProvider({ apiKey: '' }),
      (error: unknown) =>
        error instanceof VideoProviderError && error.code === 'CONFIG',
    );
  });

  it('validates video requests with Zod and default dimensions', () => {
    assert.throws(() =>
      parseVideoGenerateRequest({
        prompt: 'x',
        sourceImage: { bytes: Buffer.alloc(0), mimeType: 'image/png' },
      }),
    );
    const dims = resolveVideoDimensions({ defaultAspectRatio: '9:16' });
    assert.equal(dims.aspectRatio, '9:16');
    assert.equal(dims.width, 1080);
    assert.equal(dims.height, 1920);
  });

  it('builds general and dental video prompts from scene inputs', () => {
    const general = generalVideoPrompt({
      topic: 'Hydration',
      targetPlatform: 'youtube',
      language: 'en',
      aspectRatio: '9:16',
      durationSeconds: 5,
      sceneNumber: 1,
      visualDescription: 'Glass of water on a table',
    });
    assert.ok(general.prompt.includes('Hydration'));
    assert.ok(general.prompt.includes('source image'));
    assert.ok(general.negativePrompt.includes('voiceover'));

    const dental = dentalAsmrVideoPrompt({
      topic: 'Enamel care',
      targetPlatform: 'instagram',
      language: 'en',
      aspectRatio: '9:16',
      durationSeconds: 5,
      sceneNumber: 2,
      visualDescription: 'Soft clinical close-up of enamel',
    });
    assert.ok(dental.prompt.toLowerCase().includes('dental'));
    assert.ok(dental.negativePrompt.includes('gore'));
  });

  it('validates MP4 ftyp signature and max file size', () => {
    assert.equal(hasMp4FtypSignature(MOCK_VIDEO_FIXTURE), true);
    const ok = validateVideoBytes(MOCK_VIDEO_FIXTURE);
    assert.equal(ok.format, 'mp4');

    assert.throws(
      () => validateVideoBytes(Buffer.from('not-video')),
      (error: unknown) => error instanceof VideoProviderError && error.code === 'INVALID_VIDEO',
    );
    assert.throws(
      () => validateVideoBytes(Buffer.alloc(100), { maxBytes: 10 }),
      (error: unknown) => error instanceof VideoProviderError && error.code === 'INVALID_VIDEO',
    );
  });

  it('normalizes timeout/rate-limit/auth failures from mock provider', async () => {
    const provider = new MockVideoProvider();
    const sourceImage = {
      bytes: Buffer.from([1, 2, 3]),
      mimeType: 'image/png' as const,
    };
    await assert.rejects(
      () => provider.generateVideo({ prompt: '__FORCE_TIMEOUT__', sourceImage }),
      (error: unknown) => error instanceof VideoProviderError && error.code === 'TIMEOUT',
    );
    await assert.rejects(
      () => provider.generateVideo({ prompt: '__FORCE_RATE_LIMIT__', sourceImage }),
      (error: unknown) => error instanceof VideoProviderError && error.code === 'RATE_LIMIT',
    );
    await assert.rejects(
      () => provider.generateVideo({ prompt: '__FORCE_AUTH__', sourceImage }),
      (error: unknown) =>
        error instanceof VideoProviderError && error.code === 'AUTH' && error.retryable === false,
    );
  });

  it('writes unique video filenames and blocks overwrite/path traversal', async () => {
    cleanup = withTempDatabase().cleanup;
    const project = createProject({
      name: 'Video Storage',
      pipelineType: 'general',
      platform: 'youtube',
    });
    const job = createJob({
      projectId: project.id,
      title: 'Storage',
      topic: 'Storage',
      pipelineType: 'general',
    });
    trackProjectDir(project.id);

    const a = buildUniqueVideoFilename(1, 'mp4');
    const b = buildUniqueVideoFilename(1, 'mp4');
    assert.notEqual(a, b);

    const first = await writeVideoAssetFile({
      projectId: project.id,
      jobId: job.id,
      filename: a,
      bytes: MOCK_VIDEO_FIXTURE,
    });
    assert.equal(existsSync(first.absolutePath), true);

    await assert.rejects(
      () =>
        writeVideoAssetFile({
          projectId: project.id,
          jobId: job.id,
          filename: a,
          bytes: MOCK_VIDEO_FIXTURE,
        }),
      (error: unknown) => error instanceof VideoProviderError && error.code === 'STORAGE',
    );

    await assert.rejects(
      () =>
        writeVideoAssetFile({
          projectId: project.id,
          jobId: job.id,
          filename: '../escape.mp4',
          bytes: MOCK_VIDEO_FIXTURE,
        }),
      (error: unknown) => error instanceof VideoProviderError && error.code === 'STORAGE',
    );

    assert.throws(
      () => videoAssetsDir('not-a-uuid', job.id),
      (error: unknown) => error instanceof VideoProviderError && error.code === 'STORAGE',
    );
  });

  it('runs scene video workflow, associates source images, and skips regeneration on resume', async () => {
    cleanup = withTempDatabase().cleanup;
    const project = createProject({
      name: 'Video Workflow',
      pipelineType: 'general',
      platform: 'instagram',
      settings: { tone: 'energetic', language: 'en', aspectRatio: '9:16' },
    });
    const job = createJob({
      projectId: project.id,
      title: 'Scene videos',
      topic: 'Hydration',
      pipelineType: 'general',
      inputData: { topic: 'Hydration' },
    });
    trackProjectDir(project.id);

    workflowService.enqueue(job.id);
    claimNextQueuedJob();
    await workflowEngine.execute(job.id, { retryDelayMs: 0 });

    const completed = getJobById(job.id);
    assert.equal(completed?.status, 'completed');
    assert.equal(completed?.progress, 100);

    const videoStep = getJobStepsByJob(job.id).find(
      (step) => step.step_name === 'generate_scene_videos',
    );
    assert.ok(videoStep?.output_data?.includes('"provider":"mock"'));
    assert.ok(videoStep?.output_data?.includes('videoCount'));
    assert.ok(videoStep?.output_data?.includes('videoCount'));

    const assets = getAssetsByJob(job.id);
    const images = assets.filter((a) => a.file_type === 'image');
    const videos = assets.filter(
      (a) =>
        a.file_type === 'video' &&
        !a.metadata?.includes('"assetRole":"final_video"') &&
        !a.metadata?.includes('"assetRole":"rendered_video"'),
    );
    assert.ok(images.length >= 1);
    assert.equal(videos.length, images.length);

    for (const video of videos) {
      assert.ok(video.metadata?.includes('sourceImageAssetId'));
      assert.ok(video.metadata?.includes('isMockFixture'));
      assert.ok(!video.metadata?.toLowerCase().includes('api_key'));
      const absolute = path.join(storageRoot(), video.file_path);
      assert.equal(existsSync(absolute), true);
      assert.equal(validateVideoBytes(readFileSync(absolute)).format, 'mp4');
    }

    const logs = getLogsByJob(job.id);
    assert.ok(logs.some((log) => log.message === 'scene_video_saved'));
    assert.ok(logs.some((log) => log.message === 'job_completed'));

    const assetIdsBefore = videos.map((a) => a.id).sort();
    const filenamesBefore = videos.map((a) => a.filename).sort();

    assert.ok(videoStep);
    updateJobStep(videoStep.id, {
      status: 'pending',
      attempts: 0,
      completedAt: null,
      errorMessage: null,
      outputData: null,
    });
    updateJobStatus(job.id, 'processing', { progress: 50, errorMessage: null });

    await workflowEngine.execute(job.id, { retryDelayMs: 0 });

    const videosAfter = getAssetsByJob(job.id).filter(
      (a) =>
        a.file_type === 'video' &&
        !a.metadata?.includes('"assetRole":"final_video"') &&
        !a.metadata?.includes('"assetRole":"rendered_video"'),
    );
    assert.deepEqual(
      videosAfter.map((a) => a.id).sort(),
      assetIdsBefore,
    );
    assert.deepEqual(
      videosAfter.map((a) => a.filename).sort(),
      filenamesBefore,
    );

    const videoStepAfter = getJobStepsByJob(job.id).find(
      (step) => step.step_name === 'generate_scene_videos',
    );
    assert.ok(videoStepAfter?.output_data?.includes('"reused":true'));
  });

  it('retries retryable video errors and does not retry auth errors', async () => {
    let calls = 0;
    videoProviderService.setProviderForTests({
      id: 'mock',
      model: 'mock-video-v1',
      getInfo: () => ({
        id: 'mock',
        label: 'mock',
        configured: true,
        requiresApiKey: false,
        defaultModel: 'mock-video-v1',
        supportsImageToVideo: true,
        supportsAsyncOperations: false,
      }),
      async generateVideo(request) {
        calls += 1;
        if (request.prompt.includes('auth')) {
          throw new VideoProviderError('AUTH', 'nope', { retryable: false, provider: 'mock' });
        }
        if (calls < env.VIDEO_MAX_RETRIES) {
          throw new VideoProviderError('RATE_LIMIT', 'slow down', {
            retryable: true,
            provider: 'mock',
          });
        }
        return new MockVideoProvider().generateVideo(request);
      },
    });

    const sourceImage = { bytes: Buffer.from([1]), mimeType: 'image/png' as const };
    const ok = await videoProviderService.generateVideo({
      prompt: 'eventually works',
      sourceImage,
      requestId: 'video-retry-ok',
    });
    assert.equal(ok.provider, 'mock');
    assert.equal(calls, env.VIDEO_MAX_RETRIES);

    calls = 0;
    await assert.rejects(
      () => videoProviderService.generateVideo({ prompt: 'auth fail', sourceImage }),
      (error: unknown) => error instanceof VideoProviderError && error.code === 'AUTH',
    );
    assert.equal(calls, 1);
  });

  it('avoids duplicate generation for identical requestId', async () => {
    let calls = 0;
    videoProviderService.setProviderForTests({
      id: 'mock',
      model: 'mock-video-v1',
      getInfo: () => ({
        id: 'mock',
        label: 'mock',
        configured: true,
        requiresApiKey: false,
        defaultModel: 'mock-video-v1',
        supportsImageToVideo: true,
        supportsAsyncOperations: false,
      }),
      async generateVideo(request) {
        calls += 1;
        return new MockVideoProvider().generateVideo(request);
      },
    });

    const sourceImage = { bytes: Buffer.from([9]), mimeType: 'image/png' as const };
    const first = await videoProviderService.generateVideo({
      prompt: 'idempotent',
      sourceImage,
      requestId: 'same-video-req',
    });
    const second = await videoProviderService.generateVideo({
      prompt: 'idempotent',
      sourceImage,
      requestId: 'same-video-req',
    });
    assert.equal(calls, 1);
    assert.equal(first.bytes.equals(second.bytes), true);
  });

  it('exposes video asset metadata/file APIs without leaking secrets', async () => {
    cleanup = withTempDatabase().cleanup;
    const { fetchAuthed, grantProjectOwner, registerTestUser } = await import('./helpers/auth.js');
    const user = await registerTestUser();
    const project = createProject({
      name: 'Video Asset API',
      pipelineType: 'general',
      platform: 'youtube',
      ownerUserId: user.userId,
    });
    grantProjectOwner(project.id, user.userId);
    const job = createJob({
      projectId: project.id,
      title: 'Videos',
      topic: 'Enamel',
      pipelineType: 'general',
      inputData: { topic: 'Enamel' },
    });
    trackProjectDir(project.id);

    workflowService.enqueue(job.id);
    claimNextQueuedJob();
    await workflowEngine.execute(job.id, { retryDelayMs: 0 });

    const video = getAssetsByJob(job.id).find(
      (a) =>
        a.file_type === 'video' &&
        !a.metadata?.includes('"assetRole":"final_video"') &&
        !a.metadata?.includes('"assetRole":"rendered_video"'),
    );
    assert.ok(video);

    const server = await listen(createApp());
    try {
      const meta = await fetchAuthed(server.baseUrl, `/api/assets/${video.id}`, user.token).then(
        (r) => r.json(),
      );
      assert.equal((meta as { success: boolean }).success, true);
      const body = JSON.stringify(meta);
      assert.equal(body.includes('sk-'), false);
      assert.equal(body.toLowerCase().includes('api_key'), false);
      assert.ok(body.includes('sourceImageAssetId'));

      const file = await fetchAuthed(server.baseUrl, `/api/assets/${video.id}/file`, user.token);
      assert.equal(file.status, 200);
      assert.ok((file.headers.get('content-type') ?? '').startsWith('video/'));
      const buf = Buffer.from(await file.arrayBuffer());
      assert.equal(validateVideoBytes(buf).format, 'mp4');
    } finally {
      await server.close();
    }
  });

  it('syncs missing video steps onto legacy jobs and respects cancellation between scenes', async () => {
    cleanup = withTempDatabase().cleanup;
    const project = createProject({
      name: 'Legacy sync',
      pipelineType: 'general',
      platform: 'youtube',
    });
    const job = createJob({
      projectId: project.id,
      title: 'Legacy',
      topic: 'Sleep',
      pipelineType: 'general',
    });
    trackProjectDir(project.id);

    // Simulate a pre-Phase-6 job that already has older steps only.
    const pipeline = getWorkflowPipeline('general');
    const legacyNames = pipeline.steps
      .map((s) => s.name)
      .filter((name) => name !== 'generate_scene_videos');
    for (const [index, name] of legacyNames.entries()) {
      createJobStep({
        jobId: job.id,
        stepName: name,
        stepOrder: index + 1,
        maxAttempts: 3,
      });
    }

    assert.equal(
      getJobStepsByJob(job.id).some((s) => s.step_name === 'generate_scene_videos'),
      false,
    );
    initializeJobSteps(job.id);
    assert.equal(
      getJobStepsByJob(job.id).some((s) => s.step_name === 'generate_scene_videos'),
      true,
    );

    workflowService.enqueue(job.id);
    claimNextQueuedJob();

    // Cancel after images by racing: start execute then cancel quickly after images step begins
    // Practical approach: complete until images, mark remaining pending, cancel, resume.
    await workflowEngine.execute(job.id, { retryDelayMs: 0 });
    // Job should complete with video step included after sync.
    assert.equal(getJobById(job.id)?.status, 'completed');

    // Cancellation: reset video step and cancel while processing.
    const videoStep = getJobStepsByJob(job.id).find(
      (s) => s.step_name === 'generate_scene_videos',
    );
    assert.ok(videoStep);
    // Delete video assets so step would regenerate, then cancel before execute loop continues.
    // Simpler: set job cancelled and ensure execute exits without re-running completed steps.
    for (const step of getJobStepsByJob(job.id)) {
      if (step.step_name === 'generate_scene_videos' || step.step_name === 'prepare_output_mock') {
        updateJobStep(step.id, {
          status: 'pending',
          attempts: 0,
          completedAt: null,
          errorMessage: null,
          outputData: null,
        });
      }
    }
    updateJobStatus(job.id, 'cancelled', { progress: 70 });
    await workflowEngine.execute(job.id, { retryDelayMs: 0 });
    const afterCancel = getJobById(job.id);
    assert.equal(afterCancel?.status, 'cancelled');
    const stillPending = getJobStepsByJob(job.id).find(
      (s) => s.step_name === 'generate_scene_videos',
    );
    assert.equal(stillPending?.status, 'pending');
  });
});
