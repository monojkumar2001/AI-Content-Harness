import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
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
import {
  buildConcatDemuxerArgs,
  buildNormalizeArgs,
  detectFfmpegAvailability,
  FfmpegError,
  generateSolidColorClip,
  getFfmpegPublicStatus,
  rejectMockFixtures,
  resetFfmpegAvailabilityCacheForTests,
  resetFfmpegRunnerForTests,
  setFfmpegRunnerForTests,
  sortAndValidateSceneOrder,
  assertPathInsideRoot,
  toConcatListEntry,
  videoAssemblyService,
  ensureAssemblyWorkDir,
  ensureFinalAssetsDir,
  buildUniqueFinalFilename,
  resolveFinalWritePath,
  cleanupDir,
  validateAssembledOutput,
} from '../src/media/ffmpeg/index.js';
import { MOCK_VIDEO_FIXTURE } from '../src/providers/video/providers/mock-video.provider.js';
import { hasMp4FtypSignature } from '../src/providers/video/validation/video-file.js';
import { storageRoot } from '../src/storage/paths.js';
import { initializeJobSteps, workflowEngine } from '../src/workflow/engine/workflow-engine.js';
import { getWorkflowPipeline } from '../src/workflow/engine/workflow-registry.js';
import { workflowService } from '../src/workflow/services/workflow.service.js';
import { listen } from './helpers/http.js';
import { withTempDatabase } from './helpers/db.js';

describe('Phase 7 FFmpeg assembly', () => {
  let cleanup: (() => void) | undefined;
  const createdDirs: string[] = [];

  afterEach(async () => {
    cleanup?.();
    cleanup = undefined;
    resetFfmpegRunnerForTests();
    resetFfmpegAvailabilityCacheForTests();
    for (const dir of createdDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('detects FFmpeg and FFprobe availability without exposing paths', async () => {
    const status = await detectFfmpegAvailability({ forceRefresh: true });
    assert.equal(typeof status.ffmpegAvailable, 'boolean');
    assert.equal(typeof status.ffprobeAvailable, 'boolean');
    assert.equal(typeof status.ready, 'boolean');

    const publicStatus = await getFfmpegPublicStatus();
    const body = JSON.stringify(publicStatus);
    assert.equal(body.includes('C:\\\\'), false);
    assert.equal(body.toLowerCase().includes('.exe'), false);
    assert.equal(body.includes('FFMPEG_PATH'), false);
  });

  it('rejects invalid assembly clip ordering and duplicates', () => {
    assert.throws(
      () =>
        sortAndValidateSceneOrder([
          {
            sceneNumber: 2,
            absolutePath: '/x/a.mp4',
            assetId: '00000000-0000-4000-8000-000000000001',
            isMockFixture: false,
          },
        ]),
      (error: unknown) => error instanceof FfmpegError && error.code === 'INVALID_INPUT',
    );

    assert.throws(
      () =>
        sortAndValidateSceneOrder([
          {
            sceneNumber: 1,
            absolutePath: '/x/a.mp4',
            assetId: '00000000-0000-4000-8000-000000000001',
            isMockFixture: false,
          },
          {
            sceneNumber: 1,
            absolutePath: '/x/b.mp4',
            assetId: '00000000-0000-4000-8000-000000000002',
            isMockFixture: false,
          },
        ]),
      (error: unknown) => error instanceof FfmpegError && error.code === 'INVALID_INPUT',
    );
  });

  it('rejects mock fixtures and unsafe paths', () => {
    assert.throws(
      () =>
        rejectMockFixtures([
          {
            sceneNumber: 1,
            absolutePath: '/x/a.mp4',
            assetId: '00000000-0000-4000-8000-000000000001',
            isMockFixture: true,
          },
        ]),
      (error: unknown) => error instanceof FfmpegError && error.code === 'INVALID_INPUT',
    );

    assert.throws(
      () => assertPathInsideRoot('D:\\outside\\file.mp4', 'D:\\storage'),
      (error: unknown) => error instanceof FfmpegError && error.code === 'INVALID_INPUT',
    );
  });

  it('builds normalize and concat command argument arrays safely', () => {
    const normalize = buildNormalizeArgs({
      inputPath: 'D:/in/scene-1.mp4',
      outputPath: 'D:/tmp/n1.mp4',
      target: {
        width: 1080,
        height: 1920,
        fps: 30,
        codec: 'libx264',
        preset: 'medium',
        crf: 23,
        pixelFormat: 'yuv420p',
        fitPolicy: 'contain',
        format: 'mp4',
      },
    });
    assert.ok(normalize.includes('-i'));
    assert.ok(normalize.includes('D:/in/scene-1.mp4'));
    assert.ok(normalize.includes('-an'));
    assert.equal(normalize.includes('; rm'), false);

    const concat = buildConcatDemuxerArgs({
      concatListPath: 'D:/tmp/concat.txt',
      outputPath: 'D:/out/final.mp4',
      copy: false,
      target: {
        width: 1080,
        height: 1920,
        fps: 30,
        codec: 'libx264',
        preset: 'medium',
        crf: 23,
        pixelFormat: 'yuv420p',
        fitPolicy: 'contain',
        format: 'mp4',
      },
    });
    assert.ok(concat.includes('-f'));
    assert.ok(concat.includes('concat'));
    assert.equal(toConcatListEntry(`D:\\a\\b.mp4`).includes('file '), true);
  });

  it('handles process timeout and process failure via mockable runner', async () => {
    setFfmpegRunnerForTests({
      async run(_binary, args) {
        if (args.includes('-version')) {
          return { exitCode: 0, stdout: 'version', stderr: '' };
        }
        throw new FfmpegError('TIMEOUT', 'forced timeout', { retryable: true });
      },
    });
    resetFfmpegAvailabilityCacheForTests();
    const ready = await detectFfmpegAvailability({ forceRefresh: true });
    assert.equal(ready.ready, true);

    const dir = mkdtempSync(path.join(tmpdir(), 'timeout-assembly-'));
    createdDirs.push(dir);
    const clipPath = path.join(dir, 'scene-1.mp4');
    writeFileSync(clipPath, Buffer.alloc(128, 1));
    // Give the file an ftyp-looking head so early checks can pass until probe/run.
    writeFileSync(clipPath, MOCK_VIDEO_FIXTURE);

    await assert.rejects(
      () =>
        videoAssemblyService.assemble({
          projectId: '00000000-0000-4000-8000-000000000010',
          jobId: '00000000-0000-4000-8000-000000000011',
          clips: [
            {
              sceneNumber: 1,
              absolutePath: clipPath,
              assetId: '00000000-0000-4000-8000-000000000012',
              isMockFixture: false,
            },
          ],
          workDir: dir,
          outputPath: path.join(dir, 'out.mp4'),
        }),
      (error: unknown) =>
        error instanceof FfmpegError &&
        (error.code === 'TIMEOUT' || error.code === 'INVALID_INPUT' || error.code === 'PROCESS_FAILED'),
    );

    setFfmpegRunnerForTests({
      async run(_binary, args) {
        if (args.includes('-version')) {
          return { exitCode: 0, stdout: 'version', stderr: '' };
        }
        throw new FfmpegError('PROCESS_FAILED', 'forced fail', {
          retryable: true,
          details: { exitCode: 1, stderrTail: 'boom' },
        });
      },
    });
    resetFfmpegAvailabilityCacheForTests();
    await detectFfmpegAvailability({ forceRefresh: true });
    await assert.rejects(
      () =>
        videoAssemblyService.assemble({
          projectId: '00000000-0000-4000-8000-000000000010',
          jobId: '00000000-0000-4000-8000-000000000011',
          clips: [
            {
              sceneNumber: 1,
              absolutePath: clipPath,
              assetId: '00000000-0000-4000-8000-000000000012',
              isMockFixture: false,
            },
          ],
          workDir: dir,
          outputPath: path.join(dir, 'out2.mp4'),
        }),
      (error: unknown) =>
        error instanceof FfmpegError &&
        (error.code === 'PROCESS_FAILED' || error.code === 'INVALID_INPUT' || error.code === 'TIMEOUT'),
    );
  });

  it('validates mock fixture signature separately from playable clips', () => {
    assert.equal(hasMp4FtypSignature(MOCK_VIDEO_FIXTURE), true);
  });

  it('assembles real FFmpeg clips into a final MP4 when FFmpeg is available', async () => {
    const availability = await detectFfmpegAvailability({ forceRefresh: true });
    if (!availability.ready) {
      // Orchestration still covered by mocked tests above.
      assert.equal(availability.ready, false);
      return;
    }

    cleanup = withTempDatabase().cleanup;
    const project = createProject({
      name: 'Assembly',
      pipelineType: 'general',
      platform: 'youtube',
      settings: { aspectRatio: '9:16' },
    });
    const job = createJob({
      projectId: project.id,
      title: 'Assemble',
      topic: 'Hydration',
      pipelineType: 'general',
      inputData: { topic: 'Hydration' },
    });
    createdDirs.push(path.join(storageRoot(), project.id));

    // Integration path: run full mock pipeline (mock videos become real clips when FFmpeg exists).
    workflowService.enqueue(job.id);
    claimNextQueuedJob();
    await workflowEngine.execute(job.id, { retryDelayMs: 0 });

    const completed = getJobById(job.id);
    assert.equal(completed?.status, 'completed');

    const assemblyStep = getJobStepsByJob(job.id).find(
      (step) => step.step_name === 'assemble_final_video',
    );
    assert.ok(assemblyStep?.output_data?.includes('"provider":"ffmpeg"'));
    assert.ok(assemblyStep?.output_data?.includes('finalVideo'));

    const finals = getAssetsByJob(job.id).filter((a) =>
      a.metadata?.includes('"assetRole":"final_video"'),
    );
    assert.equal(finals.length, 1);
    const finalAsset = finals[0]!;
    assert.ok(finalAsset.metadata?.includes('"isMockFixture":false'));
    assert.ok(finalAsset.metadata?.includes('sourceVideoAssetIds'));
    const absolute = path.join(storageRoot(), finalAsset.file_path);
    assert.equal(existsSync(absolute), true);
    assert.equal(hasMp4FtypSignature(readFileSync(absolute).subarray(0, 64)), true);

    const logs = getLogsByJob(job.id);
    assert.ok(logs.some((log) => log.message === 'final_video_saved'));
    assert.ok(logs.some((log) => log.message === 'job_completed'));

    // Resume should reuse final asset.
    assert.ok(assemblyStep);
    updateJobStep(assemblyStep.id, {
      status: 'pending',
      attempts: 0,
      completedAt: null,
      errorMessage: null,
      outputData: null,
    });
    updateJobStatus(job.id, 'processing', { progress: 80, errorMessage: null });
    await workflowEngine.execute(job.id, { retryDelayMs: 0 });
    const finalsAfter = getAssetsByJob(job.id).filter((a) =>
      a.metadata?.includes('"assetRole":"final_video"'),
    );
    assert.equal(finalsAfter.length, 1);
    assert.equal(finalsAfter[0]?.id, finalAsset.id);
    const reusedStep = getJobStepsByJob(job.id).find(
      (step) => step.step_name === 'assemble_final_video',
    );
    assert.ok(reusedStep?.output_data?.includes('"reused":true'));
  });

  it('rejects assembly of explicit mock fixtures even when FFmpeg is available', async () => {
    const availability = await detectFfmpegAvailability({ forceRefresh: true });
    if (!availability.ready) {
      assert.equal(availability.ready, false);
      return;
    }

    const dir = mkdtempSync(path.join(tmpdir(), 'mock-fixture-'));
    createdDirs.push(dir);
    const mockPath = path.join(dir, 'mock.mp4');
    writeFileSync(mockPath, MOCK_VIDEO_FIXTURE);

    const workDir = path.join(dir, 'work');
    mkdirSync(workDir, { recursive: true });
    const outputPath = path.join(dir, 'final.mp4');

    await assert.rejects(
      () =>
        videoAssemblyService.assemble({
          projectId: '00000000-0000-4000-8000-000000000021',
          jobId: '00000000-0000-4000-8000-000000000022',
          clips: [
            {
              sceneNumber: 1,
              absolutePath: mockPath,
              assetId: '00000000-0000-4000-8000-000000000023',
              isMockFixture: true,
            },
          ],
          workDir,
          outputPath,
        }),
      (error: unknown) =>
        error instanceof FfmpegError &&
        error.code === 'INVALID_INPUT' &&
        error.message.includes('mock'),
    );
  });

  it('creates and validates a solid-color clip then cleans temp dirs', async () => {
    const availability = await detectFfmpegAvailability({ forceRefresh: true });
    if (!availability.ready) {
      assert.equal(availability.ready, false);
      return;
    }

    cleanup = withTempDatabase().cleanup;
    const project = createProject({
      name: 'Clip',
      pipelineType: 'general',
      platform: 'youtube',
    });
    const job = createJob({
      projectId: project.id,
      title: 'Clip',
      topic: 'Clip',
      pipelineType: 'general',
    });
    createdDirs.push(path.join(storageRoot(), project.id));

    const workDir = await ensureAssemblyWorkDir(project.id, job.id);
    const clipPath = path.join(workDir, 'clip.mp4');
    await generateSolidColorClip({
      outputPath: clipPath,
      width: 1080,
      height: 1920,
      durationSeconds: 1,
    });
    assert.equal(existsSync(clipPath), true);

    await ensureFinalAssetsDir(project.id, job.id);
    const finalPath = resolveFinalWritePath(project.id, job.id, buildUniqueFinalFilename());
    // Normalize+concat single clip via assembly service.
    const result = await videoAssemblyService.assemble({
      projectId: project.id,
      jobId: job.id,
      clips: [
        {
          sceneNumber: 1,
          absolutePath: clipPath,
          assetId: '00000000-0000-4000-8000-000000000031',
          isMockFixture: false,
        },
      ],
      workDir,
      outputPath: finalPath,
    });
    assert.ok(result.durationSeconds > 0);
    await validateAssembledOutput({
      outputPath: finalPath,
      target: {
        width: 1080,
        height: 1920,
        fps: env.VIDEO_ASSEMBLY_DEFAULT_FPS,
        codec: env.VIDEO_ASSEMBLY_DEFAULT_CODEC,
        preset: env.VIDEO_ASSEMBLY_DEFAULT_PRESET,
        crf: env.VIDEO_ASSEMBLY_DEFAULT_CRF,
        pixelFormat: 'yuv420p',
        fitPolicy: env.VIDEO_ASSEMBLY_FIT_POLICY,
        format: 'mp4',
      },
    });

    await cleanupDir(workDir);
    assert.equal(existsSync(workDir), false);
  });

  it('exposes assembly status API and secure final asset file access', async () => {
    const availability = await detectFfmpegAvailability({ forceRefresh: true });
    if (!availability.ready) {
      assert.equal(availability.ready, false);
      return;
    }

    cleanup = withTempDatabase().cleanup;
    const { fetchAuthed, grantProjectOwner, registerTestUser } = await import('./helpers/auth.js');
    const user = await registerTestUser();
    const project = createProject({
      name: 'Media API',
      pipelineType: 'general',
      platform: 'youtube',
      ownerUserId: user.userId,
    });
    grantProjectOwner(project.id, user.userId);
    const job = createJob({
      projectId: project.id,
      title: 'Media',
      topic: 'Media',
      pipelineType: 'general',
      inputData: { topic: 'Media' },
    });
    createdDirs.push(path.join(storageRoot(), project.id));

    workflowService.enqueue(job.id);
    claimNextQueuedJob();
    await workflowEngine.execute(job.id, { retryDelayMs: 0 });

    const finalAsset = getAssetsByJob(job.id).find((a) =>
      a.metadata?.includes('"assetRole":"final_video"'),
    );
    assert.ok(finalAsset);

    const server = await listen(createApp());
    try {
      const status = await fetchAuthed(
        server.baseUrl,
        '/api/media/assembly/status',
        user.token,
      ).then((r) => r.json());
      assert.equal((status as { success: boolean }).success, true);
      const statusBody = JSON.stringify(status);
      assert.equal(statusBody.toLowerCase().includes('ffmpeg.exe'), false);
      assert.equal(statusBody.includes('C:\\\\'), false);

      const file = await fetchAuthed(
        server.baseUrl,
        `/api/assets/${finalAsset.id}/file`,
        user.token,
      );
      assert.equal(file.status, 200);
      assert.ok((file.headers.get('content-type') ?? '').startsWith('video/'));
    } finally {
      await server.close();
    }
  });

  it('syncs missing assembly steps onto legacy jobs', () => {
    cleanup = withTempDatabase().cleanup;
    const project = createProject({
      name: 'Legacy assembly',
      pipelineType: 'general',
      platform: 'youtube',
    });
    const job = createJob({
      projectId: project.id,
      title: 'Legacy',
      topic: 'Legacy',
      pipelineType: 'general',
    });

    const pipeline = getWorkflowPipeline('general');
    const legacyNames = pipeline.steps
      .map((s) => s.name)
      .filter((name) => name !== 'assemble_final_video');
    for (const [index, name] of legacyNames.entries()) {
      createJobStep({
        jobId: job.id,
        stepName: name,
        stepOrder: index + 1,
        maxAttempts: 3,
      });
    }

    assert.equal(
      getJobStepsByJob(job.id).some((s) => s.step_name === 'assemble_final_video'),
      false,
    );
    initializeJobSteps(job.id);
    assert.equal(
      getJobStepsByJob(job.id).some((s) => s.step_name === 'assemble_final_video'),
      true,
    );
  });
});
