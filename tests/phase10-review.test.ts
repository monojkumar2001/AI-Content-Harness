import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import {
  getContentReviewById,
  getContentReviewHistory,
  getContentReviewsByJob,
  listContentReviews,
} from '../src/database/repositories/content-review.repository.js';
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
import { getMigrationStatus, MIGRATIONS } from '../src/database/migrate.js';
import { assetService } from '../src/modules/assets/asset.service.js';
import { buildReviewPackage } from '../src/modules/reviews/review-package.service.js';
import { reviewService } from '../src/modules/reviews/review.service.js';
import { getTransitionAction } from '../src/modules/reviews/review-transitions.js';
import { storageRoot } from '../src/storage/paths.js';
import { initializeJobSteps, workflowEngine } from '../src/workflow/engine/workflow-engine.js';
import { getWorkflowPipeline } from '../src/workflow/engine/workflow-registry.js';
import { workflowService } from '../src/workflow/services/workflow.service.js';
import {
  detectFfmpegAvailability,
  resetFfmpegAvailabilityCacheForTests,
  resetFfmpegRunnerForTests,
} from '../src/media/ffmpeg/index.js';
import { fetchAuthed, grantProjectOwner, registerTestUser } from './helpers/auth.js';
import { listen } from './helpers/http.js';
import { withTempDatabase } from './helpers/db.js';

function seedRenderedAsset(options: {
  projectId: string;
  jobId: string;
  isMockFixture?: boolean;
  validationStatus?: string;
  assetRole?: string;
  extraMeta?: Record<string, unknown>;
}) {
  const dir = path.join(storageRoot(), options.projectId, options.jobId, 'rendered');
  mkdirSync(dir, { recursive: true });
  const filename = `rendered-test-${Date.now()}.mp4`;
  const absolute = path.join(dir, filename);
  // Minimal bytes — review layer checks metadata, not FFmpeg re-validation.
  writeFileSync(absolute, Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]));
  return assetService.create({
    projectId: options.projectId,
    jobId: options.jobId,
    filename,
    originalFilename: filename,
    filePath: path.relative(storageRoot(), absolute),
    fileType: 'video',
    mimeType: 'video/mp4',
    fileSize: 8,
    metadata: {
      assetRole: options.assetRole ?? 'rendered_video',
      provider: 'ffmpeg',
      model: 'local-ffmpeg',
      width: 320,
      height: 568,
      fps: 15,
      durationSeconds: 2,
      hasAudio: true,
      hasSubtitleStream: false,
      subtitleMode: 'omit',
      voiceoverEnabled: true,
      musicEnabled: false,
      subtitlesEnabled: false,
      validationStatus: options.validationStatus ?? 'valid',
      isMockFixture: options.isMockFixture ?? false,
      ...options.extraMeta,
    },
  });
}

describe('Phase 10 content review', () => {
  let cleanup: (() => void) | undefined;
  const createdDirs: string[] = [];

  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
    resetFfmpegRunnerForTests();
    resetFfmpegAvailabilityCacheForTests();
    for (const dir of createdDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('registers content review migration', () => {
    cleanup = withTempDatabase().cleanup;
    assert.ok(MIGRATIONS.some((m) => m.id === '006_create_content_reviews'));
    const status = getMigrationStatus();
    assert.equal(
      status.find((s) => s.id === '006_create_content_reviews')?.status,
      'applied',
    );
  });

  it('enforces review state transition matrix', () => {
    assert.equal(getTransitionAction('pending_review', 'approved'), 'approved');
    assert.equal(getTransitionAction('pending_review', 'rejected'), 'rejected');
    assert.equal(
      getTransitionAction('pending_review', 'revision_requested'),
      'revision_requested',
    );
    assert.equal(getTransitionAction('pending_review', 'superseded'), 'superseded');
    assert.equal(getTransitionAction('revision_requested', 'superseded'), 'superseded');
    assert.equal(getTransitionAction('approved', 'rejected'), null);
    assert.equal(getTransitionAction('approved', 'revision_requested'), null);
    assert.equal(getTransitionAction('rejected', 'approved'), null);
    assert.equal(getTransitionAction('superseded', 'approved'), null);
  });

  it('creates pending review for rendered asset and is idempotent', () => {
    cleanup = withTempDatabase().cleanup;
    const project = createProject({
      name: 'Review',
      pipelineType: 'general',
      platform: 'youtube',
    });
    const job = createJob({
      projectId: project.id,
      title: 'T',
      topic: 'Topic',
      pipelineType: 'general',
    });
    createdDirs.push(path.join(storageRoot(), project.id));
    const asset = seedRenderedAsset({ projectId: project.id, jobId: job.id });

    const first = reviewService.ensureReviewForRenderedAsset({
      projectId: project.id,
      jobId: job.id,
      renderedAssetId: asset.id,
    });
    assert.equal(first.status, 'pending_review');
    assert.equal(first.version, 1);
    assert.equal(first.renderedAssetId, asset.id);

    const second = reviewService.ensureReviewForRenderedAsset({
      projectId: project.id,
      jobId: job.id,
      renderedAssetId: asset.id,
    });
    assert.equal(second.id, first.id);
    assert.equal(getContentReviewsByJob(job.id).length, 1);

    const history = getContentReviewHistory(first.id);
    assert.equal(history.length, 1);
    assert.equal(history[0]?.action, 'created');
  });

  it('rejects mock fixtures and missing/cross-project assets', () => {
    cleanup = withTempDatabase().cleanup;
    const project = createProject({
      name: 'A',
      pipelineType: 'general',
      platform: 'youtube',
    });
    const other = createProject({
      name: 'B',
      pipelineType: 'general',
      platform: 'youtube',
    });
    const job = createJob({
      projectId: project.id,
      title: 'T',
      topic: 'T',
      pipelineType: 'general',
    });
    const otherJob = createJob({
      projectId: other.id,
      title: 'T2',
      topic: 'T2',
      pipelineType: 'general',
    });
    createdDirs.push(path.join(storageRoot(), project.id));
    createdDirs.push(path.join(storageRoot(), other.id));

    const mockAsset = seedRenderedAsset({
      projectId: project.id,
      jobId: job.id,
      isMockFixture: true,
    });
    assert.throws(
      () =>
        reviewService.ensureReviewForRenderedAsset({
          projectId: project.id,
          jobId: job.id,
          renderedAssetId: mockAsset.id,
        }),
      (error: unknown) =>
        error instanceof Error &&
        'code' in error &&
        (error as { code: string }).code === 'MOCK_FIXTURE_NOT_REVIEWABLE',
    );

    assert.throws(
      () =>
        reviewService.ensureReviewForRenderedAsset({
          projectId: project.id,
          jobId: job.id,
          renderedAssetId: '00000000-0000-4000-8000-000000000099',
        }),
      (error: unknown) =>
        error instanceof Error &&
        'code' in error &&
        (error as { code: string }).code === 'ASSET_NOT_FOUND',
    );

    const foreign = seedRenderedAsset({ projectId: other.id, jobId: otherJob.id });
    assert.throws(
      () =>
        reviewService.ensureReviewForRenderedAsset({
          projectId: project.id,
          jobId: job.id,
          renderedAssetId: foreign.id,
        }),
      (error: unknown) =>
        error instanceof Error &&
        'code' in error &&
        (error as { code: string }).code === 'ASSET_OWNERSHIP_INVALID',
    );
  });

  it('builds review package with script, scenes, subtitles, and optional missing assets', () => {
    cleanup = withTempDatabase().cleanup;
    const project = createProject({
      name: 'Pkg',
      pipelineType: 'general',
      platform: 'youtube',
    });
    const job = createJob({
      projectId: project.id,
      title: 'Hydration Short',
      topic: 'Hydration',
      pipelineType: 'general',
    });
    createdDirs.push(path.join(storageRoot(), project.id));

    createJobStep({
      jobId: job.id,
      stepName: 'generate_script_mock',
      stepOrder: 1,
      maxAttempts: 3,
    });
    const scriptStep = getJobStepsByJob(job.id)[0]!;
    updateJobStep(scriptStep.id, {
      status: 'completed',
      outputData: {
        script: 'Drink water daily for focus.',
        description: 'A short about hydration',
        hashtags: ['#hydration', '#health'],
      },
      completedAt: new Date().toISOString(),
    });

    createJobStep({
      jobId: job.id,
      stepName: 'generate_scene_plan_mock',
      stepOrder: 2,
      maxAttempts: 3,
    });
    const sceneStep = getJobStepsByJob(job.id).find(
      (s) => s.step_name === 'generate_scene_plan_mock',
    )!;
    updateJobStep(sceneStep.id, {
      status: 'completed',
      outputData: {
        scenes: [
          { scene_number: 1, narration: 'Intro' },
          { scene_number: 2, narration: 'Tip' },
        ],
      },
      completedAt: new Date().toISOString(),
    });

    const rendered = seedRenderedAsset({
      projectId: project.id,
      jobId: job.id,
      extraMeta: { subtitlesEnabled: true, subtitleMode: 'burn' },
    });

    const base = path.join(storageRoot(), project.id, job.id);
    mkdirSync(path.join(base, 'subtitles'), { recursive: true });
    const subPath = path.join(base, 'subtitles', 'cues.srt');
    writeFileSync(subPath, '1\n00:00:00,000 --> 00:00:01,000\nHi\n');
    assetService.create({
      projectId: project.id,
      jobId: job.id,
      filename: 'cues.srt',
      originalFilename: 'cues.srt',
      filePath: path.relative(storageRoot(), subPath),
      fileType: 'subtitle',
      mimeType: 'application/x-subrip',
      fileSize: 40,
      metadata: { assetRole: 'subtitles', format: 'srt' },
    });

    mkdirSync(path.join(base, 'derived'), { recursive: true });
    const imgPath = path.join(base, 'derived', 'scene-1.png');
    writeFileSync(imgPath, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    assetService.create({
      projectId: project.id,
      jobId: job.id,
      filename: 'scene-1.png',
      originalFilename: 'scene-1.png',
      filePath: path.relative(storageRoot(), imgPath),
      fileType: 'image',
      mimeType: 'image/png',
      fileSize: 4,
      metadata: { sceneNumber: 1 },
    });

    const pkg = buildReviewPackage({
      projectId: project.id,
      jobId: job.id,
      renderedAssetId: rendered.id,
    });

    assert.equal(pkg.content.title, 'Hydration Short');
    assert.equal(pkg.content.script, 'Drink water daily for focus.');
    assert.ok(Array.isArray(pkg.content.scenePlan));
    assert.equal(pkg.content.scenePlan?.length, 2);
    assert.equal(pkg.content.sceneImages.length, 1);
    assert.equal(pkg.subtitles.asset.available, true);
    assert.equal(pkg.subtitles.format, 'srt');
    assert.equal(pkg.audio.backgroundMusic.available, false);
    assert.ok(pkg.warnings.some((w) => w.includes('voiceover') || w.includes('scene video')));
    assert.equal(JSON.stringify(pkg).includes(storageRoot()), false);
  });

  it('approves, rejects, and requests revision with history and validation', async () => {
    cleanup = withTempDatabase().cleanup;
    const owner = await registerTestUser();
    const project = createProject({
      name: 'Decide',
      pipelineType: 'general',
      platform: 'youtube',
      ownerUserId: owner.userId,
    });
    grantProjectOwner(project.id, owner.userId);
    const job = createJob({
      projectId: project.id,
      title: 'D',
      topic: 'D',
      pipelineType: 'general',
    });
    createdDirs.push(path.join(storageRoot(), project.id));

    const assetA = seedRenderedAsset({ projectId: project.id, jobId: job.id });
    const reviewA = reviewService.ensureReviewForRenderedAsset({
      projectId: project.id,
      jobId: job.id,
      renderedAssetId: assetA.id,
    });

    // Rejection requires notes
    assert.throws(() => reviewService.reject(reviewA.id, {}, owner.userId));

    const rejected = reviewService.reject(
      reviewA.id,
      { notes: 'Audio is too quiet', actorId: 'client-spoof' },
      owner.userId,
    );
    assert.equal(rejected.review.status, 'rejected');
    assert.equal(rejected.review.renderedAssetId, assetA.id);
    assert.equal(rejected.review.reviewedBy, owner.userId);
    assert.equal(getContentReviewHistory(reviewA.id).length, 2);

    // Rejected cannot be approved
    assert.throws(() =>
      reviewService.approve(reviewA.id, { notes: 'nope' }, owner.userId),
    );

    // New render → new version; old rejected history unchanged
    const assetB = seedRenderedAsset({ projectId: project.id, jobId: job.id });
    const reviewB = reviewService.ensureReviewForRenderedAsset({
      projectId: project.id,
      jobId: job.id,
      renderedAssetId: assetB.id,
    });
    assert.equal(reviewB.version, 2);
    assert.equal(getContentReviewById(reviewA.id)?.status, 'rejected');
    assert.equal(getContentReviewHistory(reviewA.id).every((h) => h.new_status !== 'approved'), true);

    // Revision requires notes
    assert.throws(() => reviewService.requestRevision(reviewB.id, {}, owner.userId));

    const revised = reviewService.requestRevision(
      reviewB.id,
      {
        notes: 'Fix pacing',
        revisionInstructions: 'Shorten scene 2',
        actorId: 'client-spoof',
      },
      owner.userId,
    );
    assert.equal(revised.review.status, 'revision_requested');
    assert.equal(revised.review.reviewedBy, owner.userId);

    // revision_requested cannot be approved
    assert.throws(() => reviewService.approve(reviewB.id, { notes: 'x' }, owner.userId));

    // Third render supersedes revision_requested
    const assetC = seedRenderedAsset({ projectId: project.id, jobId: job.id });
    const reviewC = reviewService.ensureReviewForRenderedAsset({
      projectId: project.id,
      jobId: job.id,
      renderedAssetId: assetC.id,
    });
    assert.equal(reviewC.version, 3);
    assert.equal(getContentReviewById(reviewB.id)?.status, 'superseded');
    assert.throws(() => reviewService.approve(reviewB.id, { notes: 'stale' }, owner.userId));

    const approved = reviewService.approve(
      reviewC.id,
      { notes: 'Looks good', actorId: 'client-spoof' },
      owner.userId,
    );
    assert.equal(approved.review.status, 'approved');
    assert.equal(approved.review.renderedAssetId, assetC.id);
    assert.equal(approved.review.reviewedBy, owner.userId);
    assert.ok(approved.disclaimer.includes('editorial'));

    // Approved is terminal
    assert.throws(() =>
      reviewService.reject(reviewC.id, { notes: 'too late' }, owner.userId),
    );
    assert.throws(() =>
      reviewService.requestRevision(reviewC.id, { notes: 'too late' }, owner.userId),
    );

    const hist = getContentReviewHistory(reviewC.id);
    assert.ok(hist.some((h) => h.action === 'created'));
    assert.ok(hist.some((h) => h.action === 'approved'));
  });

  it('does not write history on failed transitions', async () => {
    cleanup = withTempDatabase().cleanup;
    const owner = await registerTestUser();
    const project = createProject({
      name: 'FailHist',
      pipelineType: 'general',
      platform: 'youtube',
      ownerUserId: owner.userId,
    });
    grantProjectOwner(project.id, owner.userId);
    const job = createJob({
      projectId: project.id,
      title: 'F',
      topic: 'F',
      pipelineType: 'general',
    });
    createdDirs.push(path.join(storageRoot(), project.id));
    const asset = seedRenderedAsset({ projectId: project.id, jobId: job.id });
    const review = reviewService.ensureReviewForRenderedAsset({
      projectId: project.id,
      jobId: job.id,
      renderedAssetId: asset.id,
    });
    reviewService.approve(review.id, { notes: 'ok' }, owner.userId);
    const before = getContentReviewHistory(review.id).length;
    assert.throws(() => reviewService.reject(review.id, { notes: 'no' }, owner.userId));
    assert.equal(getContentReviewHistory(review.id).length, before);
  });

  it('handles concurrent approval attempts without corrupting state', async () => {
    cleanup = withTempDatabase().cleanup;
    const owner = await registerTestUser();
    const project = createProject({
      name: 'Race',
      pipelineType: 'general',
      platform: 'youtube',
      ownerUserId: owner.userId,
    });
    grantProjectOwner(project.id, owner.userId);
    const job = createJob({
      projectId: project.id,
      title: 'R',
      topic: 'R',
      pipelineType: 'general',
    });
    createdDirs.push(path.join(storageRoot(), project.id));
    const asset = seedRenderedAsset({ projectId: project.id, jobId: job.id });
    const review = reviewService.ensureReviewForRenderedAsset({
      projectId: project.id,
      jobId: job.id,
      renderedAssetId: asset.id,
    });

    let success = 0;
    let conflict = 0;
    const run = () => {
      try {
        reviewService.approve(review.id, { notes: 'race' }, owner.userId);
        success += 1;
      } catch {
        conflict += 1;
      }
    };
    run();
    run();
    assert.equal(success, 1);
    assert.equal(conflict, 1);
    assert.equal(getContentReviewById(review.id)?.status, 'approved');
    assert.equal(
      getContentReviewHistory(review.id).filter((h) => h.action === 'approved').length,
      1,
    );
  });

  it('lists reviews with filters and pagination', async () => {
    cleanup = withTempDatabase().cleanup;
    const owner = await registerTestUser();
    const project = createProject({
      name: 'List',
      pipelineType: 'general',
      platform: 'youtube',
      ownerUserId: owner.userId,
    });
    grantProjectOwner(project.id, owner.userId);
    const job1 = createJob({
      projectId: project.id,
      title: '1',
      topic: '1',
      pipelineType: 'general',
    });
    const job2 = createJob({
      projectId: project.id,
      title: '2',
      topic: '2',
      pipelineType: 'general',
    });
    createdDirs.push(path.join(storageRoot(), project.id));

    const a1 = seedRenderedAsset({ projectId: project.id, jobId: job1.id });
    const a2 = seedRenderedAsset({ projectId: project.id, jobId: job2.id });
    const r1 = reviewService.ensureReviewForRenderedAsset({
      projectId: project.id,
      jobId: job1.id,
      renderedAssetId: a1.id,
    });
    reviewService.ensureReviewForRenderedAsset({
      projectId: project.id,
      jobId: job2.id,
      renderedAssetId: a2.id,
    });
    reviewService.approve(r1.id, { notes: 'ok' }, owner.userId);

    const pending = listContentReviews({
      projectId: project.id,
      status: 'pending_review',
      limit: 10,
      offset: 0,
    });
    assert.equal(pending.total, 1);

    const page = reviewService.list(
      {
        projectId: project.id,
        limit: 1,
        offset: 0,
      },
      owner.userId,
    );
    assert.equal(page.items.length, 1);
    assert.equal(page.total, 2);
    assert.equal(page.limit, 1);
  });

  it('exposes review REST APIs with Zod validation', async () => {
    cleanup = withTempDatabase().cleanup;
    const owner = await registerTestUser();
    const project = createProject({
      name: 'API',
      pipelineType: 'general',
      platform: 'youtube',
      ownerUserId: owner.userId,
    });
    grantProjectOwner(project.id, owner.userId);
    const job = createJob({
      projectId: project.id,
      title: 'API',
      topic: 'API',
      pipelineType: 'general',
    });
    createdDirs.push(path.join(storageRoot(), project.id));
    const asset = seedRenderedAsset({ projectId: project.id, jobId: job.id });
    const review = reviewService.ensureReviewForRenderedAsset({
      projectId: project.id,
      jobId: job.id,
      renderedAssetId: asset.id,
    });

    const server = await listen(createApp());
    try {
      const listRes = await fetchAuthed(
        server.baseUrl,
        `/api/reviews?projectId=${project.id}&status=pending_review`,
        owner.token,
      );
      assert.equal(listRes.status, 200);
      const listBody = (await listRes.json()) as {
        success: boolean;
        data: { items: Array<{ id: string }>; total: number };
      };
      assert.equal(listBody.success, true);
      assert.equal(listBody.data.total, 1);

      const detail = await fetchAuthed(server.baseUrl, `/api/reviews/${review.id}`, owner.token);
      assert.equal(detail.status, 200);
      const detailBody = (await detail.json()) as {
        data: {
          review: { status: string; renderedAssetId: string };
          package: { content: { title: string | null } };
          auth: { authenticated: boolean };
          renderedAsset: { fileUrl: string };
        };
      };
      assert.equal(detailBody.data.review.status, 'pending_review');
      assert.equal(detailBody.data.review.renderedAssetId, asset.id);
      assert.equal(detailBody.data.auth.authenticated, true);
      assert.equal(detailBody.data.renderedAsset.fileUrl, `/api/assets/${asset.id}/file`);
      assert.equal(JSON.stringify(detailBody).includes(storageRoot()), false);

      const badReject = await fetchAuthed(
        server.baseUrl,
        `/api/reviews/${review.id}/reject`,
        owner.token,
        { method: 'POST', body: JSON.stringify({}) },
      );
      assert.equal(badReject.status, 400);

      const approveRes = await fetchAuthed(
        server.baseUrl,
        `/api/reviews/${review.id}/approve`,
        owner.token,
        {
          method: 'POST',
          body: JSON.stringify({ notes: 'Ship it', actorId: 'spoofed-actor' }),
        },
      );
      assert.equal(approveRes.status, 200);
      const approveBody = (await approveRes.json()) as {
        data: { review: { reviewedBy: string } };
      };
      assert.equal(approveBody.data.review.reviewedBy, owner.userId);

      const hist = await fetchAuthed(
        server.baseUrl,
        `/api/reviews/${review.id}/history`,
        owner.token,
      );
      assert.equal(hist.status, 200);
      const histBody = (await hist.json()) as { data: Array<{ action: string }> };
      assert.ok(histBody.data.some((h) => h.action === 'approved'));

      const jobReview = await fetchAuthed(
        server.baseUrl,
        `/api/jobs/${job.id}/review`,
        owner.token,
      );
      assert.equal(jobReview.status, 200);
      const jobBody = (await jobReview.json()) as {
        data: { editorialStatus: string; jobStatus: string };
      };
      assert.equal(jobBody.data.editorialStatus, 'approved');
      assert.notEqual(jobBody.data.jobStatus, 'approved');
    } finally {
      await server.close();
    }
  });

  it('creates review after successful workflow render and resume is idempotent', async () => {
    const availability = await detectFfmpegAvailability({ forceRefresh: true });
    if (!availability.ready) {
      assert.equal(availability.ready, false);
      return;
    }

    cleanup = withTempDatabase().cleanup;
    const project = createProject({
      name: 'WF Review',
      pipelineType: 'general',
      platform: 'youtube',
      settings: { aspectRatio: '9:16' },
    });
    const job = createJob({
      projectId: project.id,
      title: 'WF',
      topic: 'Hydration tips for focus',
      pipelineType: 'general',
      inputData: {
        topic: 'Hydration tips for focus',
        voiceoverEnabled: true,
        subtitlesEnabled: true,
        subtitleMode: 'omit',
      },
    });
    createdDirs.push(path.join(storageRoot(), project.id));

    workflowService.enqueue(job.id);
    claimNextQueuedJob();
    await workflowEngine.execute(job.id, { retryDelayMs: 0 });

    assert.equal(getJobById(job.id)?.status, 'completed');
    const rendered = getAssetsByJob(job.id).filter((a) =>
      a.metadata?.includes('"assetRole":"rendered_video"'),
    );
    assert.equal(rendered.length, 1);

    const reviews = getContentReviewsByJob(job.id);
    assert.equal(reviews.length, 1);
    assert.equal(reviews[0]?.status, 'pending_review');
    assert.equal(reviews[0]?.rendered_asset_id, rendered[0]!.id);
    assert.ok(getLogsByJob(job.id).some((l) => l.message === 'content_review_ensured'));

    // Resume render step — must not duplicate reviews
    const renderStep = getJobStepsByJob(job.id).find(
      (s) => s.step_name === 'render_final_video',
    )!;
    updateJobStep(renderStep.id, {
      status: 'pending',
      attempts: 0,
      completedAt: null,
      errorMessage: null,
      outputData: null,
    });
    updateJobStatus(job.id, 'processing', { progress: 90, errorMessage: null });
    await workflowEngine.execute(job.id, { retryDelayMs: 0 });
    assert.equal(getContentReviewsByJob(job.id).length, 1);
  });

  it('requires authentication for review APIs', async () => {
    cleanup = withTempDatabase().cleanup;
    const server = await listen(createApp());
    try {
      const res = await fetch(`${server.baseUrl}/api/reviews`);
      assert.equal(res.status, 401);
    } finally {
      await server.close();
    }
  });

  it('keeps Phase 9 render step names and syncs nothing review-specific into pipeline ids', () => {
    const general = getWorkflowPipeline('general');
    assert.ok(general.steps.some((s) => s.name === 'render_final_video'));
    assert.equal(
      general.steps.some((s) => s.name === 'awaiting_approval'),
      false,
    );
    cleanup = withTempDatabase().cleanup;
    const project = createProject({
      name: 'Legacy',
      pipelineType: 'general',
      platform: 'youtube',
    });
    const job = createJob({
      projectId: project.id,
      title: 'L',
      topic: 'L',
      pipelineType: 'general',
    });
    for (const [index, step] of general.steps.entries()) {
      createJobStep({
        jobId: job.id,
        stepName: step.name,
        stepOrder: index + 1,
        maxAttempts: 3,
      });
    }
    initializeJobSteps(job.id);
    assert.equal(getJobStepsByJob(job.id).length, general.steps.length);
  });
});
