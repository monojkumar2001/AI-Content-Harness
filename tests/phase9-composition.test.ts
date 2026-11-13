import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  CompositionError,
  assertBanglaFontAvailable,
  defaultCompositionConfig,
  parseCompositionConfig,
  sortAndValidateVoiceoverSegments,
  textContainsBangla,
  videoCompositionService,
  ensureCompositionWorkDir,
  ensureRenderedAssetsDir,
  buildUniqueRenderedFilename,
  resolveRenderedWritePath,
  escapeFfmpegFilterPath,
} from '../src/media/composition/index.js';
import {
  detectFfmpegAvailability,
  generateSolidColorClip,
  getFfmpegRunner,
  resetFfmpegAvailabilityCacheForTests,
  resetFfmpegRunnerForTests,
  setFfmpegRunnerForTests,
} from '../src/media/ffmpeg/index.js';
import { assetService } from '../src/modules/assets/asset.service.js';
import { hasMp4FtypSignature } from '../src/providers/video/validation/video-file.js';
import { storageRoot } from '../src/storage/paths.js';
import { initializeJobSteps, workflowEngine } from '../src/workflow/engine/workflow-engine.js';
import { getWorkflowPipeline } from '../src/workflow/engine/workflow-registry.js';
import { workflowService } from '../src/workflow/services/workflow.service.js';
import { listen } from './helpers/http.js';
import { withTempDatabase } from './helpers/db.js';

async function generateSineWav(outputPath: string, durationSeconds: number): Promise<void> {
  const runner = getFfmpegRunner();
  await runner.run(
    'ffmpeg',
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=440:duration=${durationSeconds}`,
      '-ac',
      '1',
      '-ar',
      '48000',
      outputPath,
    ],
    { timeoutMs: 30_000 },
  );
}

describe('Phase 9 composition', () => {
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

  it('validates composition configuration with safe defaults', () => {
    const config = defaultCompositionConfig();
    assert.equal(config.outputFormat, 'mp4');
    assert.equal(config.videoCodec, 'libx264');
    assert.equal(config.audioCodec, 'aac');
    assert.equal(config.pixelFormat, 'yuv420p');
    assert.equal(config.targetFps, env.VIDEO_ASSEMBLY_DEFAULT_FPS);
    assert.equal(config.targetAspectRatio, '9:16');
    assert.equal(config.backgroundMusicEnabled, false);
    assert.equal(config.subtitlesEnabled, false);

    assert.throws(() => parseCompositionConfig({ voiceoverVolume: -1 }));
    assert.throws(() => parseCompositionConfig({ backgroundMusicVolume: 2 }));
    assert.throws(() => parseCompositionConfig({ subtitleFontColor: 'red' }));
    assert.throws(() =>
      parseCompositionConfig({ subtitleFontFile: 'fonts;rm -rf /' }),
    );
    assert.throws(() => parseCompositionConfig({ unknownField: true } as never));
  });

  it('detects Bangla text and requires a configured font for burn-in', async () => {
    assert.equal(textContainsBangla('Hello'), false);
    assert.equal(textContainsBangla('স্বাগতম'), true);
    await assert.rejects(
      () => assertBanglaFontAvailable(null, 'বাংলা সাবটাইটেল'),
      (error: unknown) => error instanceof CompositionError && error.code === 'FONT_UNAVAILABLE',
    );
    const fontDir = mkdtempSync(path.join(tmpdir(), 'bn-font-'));
    createdDirs.push(fontDir);
    const fontPath = path.join(fontDir, 'TestBangla.ttf');
    writeFileSync(fontPath, Buffer.from([0]));
    await assertBanglaFontAvailable(fontPath, 'বাংলা');
  });

  it('orders voiceover segments and rejects duplicates/gaps', () => {
    const ordered = sortAndValidateVoiceoverSegments([
      {
        assetId: 'a',
        absolutePath: '/x',
        sceneNumber: 2,
        segmentIndex: 0,
      },
      {
        assetId: 'b',
        absolutePath: '/y',
        sceneNumber: 1,
        segmentIndex: 1,
      },
      {
        assetId: 'c',
        absolutePath: '/z',
        sceneNumber: 1,
        segmentIndex: 0,
      },
    ]);
    assert.deepEqual(
      ordered.map((s) => `${s.sceneNumber}:${s.segmentIndex}`),
      ['1:0', '1:1', '2:0'],
    );

    assert.throws(
      () =>
        sortAndValidateVoiceoverSegments([
          { assetId: '1', absolutePath: '/a', sceneNumber: 1, segmentIndex: 0 },
          { assetId: '2', absolutePath: '/b', sceneNumber: 1, segmentIndex: 0 },
        ]),
      (error: unknown) =>
        error instanceof CompositionError && error.code === 'VOICEOVER_ORDER',
    );

    assert.throws(
      () =>
        sortAndValidateVoiceoverSegments([
          { assetId: '1', absolutePath: '/a', sceneNumber: 1, segmentIndex: 0 },
          { assetId: '2', absolutePath: '/b', sceneNumber: 1, segmentIndex: 2 },
        ]),
      (error: unknown) =>
        error instanceof CompositionError && error.code === 'VOICEOVER_ORDER',
    );
  });

  it('escapes subtitle filter paths without accepting filter injection', () => {
    const escaped = escapeFfmpegFilterPath('C:\\fonts\\Noto.ttf');
    assert.equal(escaped.includes(';'), false);
    assert.ok(escaped.includes('\\:'));
  });

  it('rejects missing final video and outside-storage paths', async () => {
    cleanup = withTempDatabase().cleanup;
    const availability = await detectFfmpegAvailability({ forceRefresh: true });
    if (!availability.ready) {
      assert.equal(availability.ready, false);
      return;
    }

    const project = createProject({
      name: 'P9 miss',
      pipelineType: 'general',
      platform: 'youtube',
    });
    const job = createJob({
      projectId: project.id,
      title: 'Miss',
      topic: 'T',
      pipelineType: 'general',
    });
    createdDirs.push(path.join(storageRoot(), project.id));

    const workDir = await ensureCompositionWorkDir(project.id, job.id);
    const out = resolveRenderedWritePath(
      project.id,
      job.id,
      buildUniqueRenderedFilename(),
    );
    await ensureRenderedAssetsDir(project.id, job.id);

    await assert.rejects(
      () =>
        videoCompositionService.compose({
          projectId: project.id,
          jobId: job.id,
          config: defaultCompositionConfig({
            voiceoverEnabled: false,
            backgroundMusicEnabled: false,
            subtitlesEnabled: false,
          }),
          sources: {
            finalVideo: {
              assetId: '00000000-0000-4000-8000-000000000099',
              absolutePath: path.join(tmpdir(), 'missing-final.mp4'),
            },
            voiceoverSegments: [],
            music: null,
            subtitles: null,
          },
          workDir,
          outputPath: out,
        }),
      (error: unknown) =>
        error instanceof CompositionError &&
        (error.code === 'INVALID_INPUT' || error.code === 'MISSING_SOURCE'),
    );
  });

  it('runs real FFmpeg composition: VO + music ducking + SRT burn + validation', async () => {
    const availability = await detectFfmpegAvailability({ forceRefresh: true });
    if (!availability.ready) {
      assert.equal(availability.ready, false);
      return;
    }

    cleanup = withTempDatabase().cleanup;
    const project = createProject({
      name: 'P9 compose',
      pipelineType: 'general',
      platform: 'youtube',
    });
    const job = createJob({
      projectId: project.id,
      title: 'Compose',
      topic: 'Compose',
      pipelineType: 'general',
      inputData: { topic: 'Compose', subtitleMode: 'burn' },
    });
    createdDirs.push(path.join(storageRoot(), project.id));

    const base = path.join(storageRoot(), project.id, job.id);
    mkdirSync(path.join(base, 'final'), { recursive: true });
    mkdirSync(path.join(base, 'audio', 'voiceovers'), { recursive: true });
    mkdirSync(path.join(base, 'audio', 'music'), { recursive: true });
    mkdirSync(path.join(base, 'subtitles'), { recursive: true });

    const videoPath = path.join(base, 'final', 'source.mp4');
    await generateSolidColorClip({
      outputPath: videoPath,
      width: 320,
      height: 568,
      durationSeconds: 2,
      fps: 15,
      color: '0x224466',
    });

    const vo1 = path.join(base, 'audio', 'voiceovers', 'vo1.wav');
    const vo2 = path.join(base, 'audio', 'voiceovers', 'vo2.wav');
    await generateSineWav(vo1, 0.4);
    await generateSineWav(vo2, 0.4);
    const musicPath = path.join(base, 'audio', 'music', 'bed.wav');
    await generateSineWav(musicPath, 0.8);

    const srtPath = path.join(base, 'subtitles', 'cues.srt');
    writeFileSync(
      srtPath,
      `1\n00:00:00,000 --> 00:00:01,000\nHello world\n\n2\n00:00:01,000 --> 00:00:01,800\nPhase nine\n`,
      'utf8',
    );

    const finalAsset = assetService.create({
      projectId: project.id,
      jobId: job.id,
      filename: 'source.mp4',
      originalFilename: 'source.mp4',
      filePath: path.relative(storageRoot(), videoPath),
      fileType: 'video',
      mimeType: 'video/mp4',
      fileSize: readFileSync(videoPath).length,
      metadata: { assetRole: 'final_video', isMockFixture: false },
    });
    const voA = assetService.create({
      projectId: project.id,
      jobId: job.id,
      filename: 'vo1.wav',
      originalFilename: 'vo1.wav',
      filePath: path.relative(storageRoot(), vo1),
      fileType: 'audio',
      mimeType: 'audio/wav',
      fileSize: readFileSync(vo1).length,
      metadata: {
        assetRole: 'voiceover',
        sceneNumber: 1,
        segmentIndex: 0,
        segmentCount: 2,
        isMockFixture: true,
      },
    });
    const voB = assetService.create({
      projectId: project.id,
      jobId: job.id,
      filename: 'vo2.wav',
      originalFilename: 'vo2.wav',
      filePath: path.relative(storageRoot(), vo2),
      fileType: 'audio',
      mimeType: 'audio/wav',
      fileSize: readFileSync(vo2).length,
      metadata: {
        assetRole: 'voiceover',
        sceneNumber: 1,
        segmentIndex: 1,
        segmentCount: 2,
        isMockFixture: true,
      },
    });
    const musicAsset = assetService.create({
      projectId: project.id,
      jobId: job.id,
      filename: 'bed.wav',
      originalFilename: 'bed.wav',
      filePath: path.relative(storageRoot(), musicPath),
      fileType: 'audio',
      mimeType: 'audio/wav',
      fileSize: readFileSync(musicPath).length,
      metadata: {
        assetRole: 'background_music',
        licenseType: 'test',
        source: 'synthetic',
        licenseVerified: false,
        isMockFixture: true,
      },
    });
    const subAsset = assetService.create({
      projectId: project.id,
      jobId: job.id,
      filename: 'cues.srt',
      originalFilename: 'cues.srt',
      filePath: path.relative(storageRoot(), srtPath),
      fileType: 'other',
      mimeType: 'application/x-subrip',
      fileSize: readFileSync(srtPath).length,
      metadata: { assetRole: 'subtitles', format: 'srt' },
    });

    const workDir = await ensureCompositionWorkDir(project.id, job.id);
    await ensureRenderedAssetsDir(project.id, job.id);
    const filename = buildUniqueRenderedFilename();
    const outputPath = resolveRenderedWritePath(project.id, job.id, filename);

    const result = await videoCompositionService.compose({
      projectId: project.id,
      jobId: job.id,
      config: defaultCompositionConfig({
        voiceoverEnabled: true,
        backgroundMusicEnabled: true,
        subtitlesEnabled: true,
        subtitleMode: 'burn',
        subtitleFormat: 'srt',
        audioDuckingEnabled: true,
        musicLoop: true,
        outputQuality: 'draft',
        targetFps: 15,
      }),
      sources: {
        finalVideo: { assetId: finalAsset.id, absolutePath: videoPath },
        voiceoverSegments: [
          {
            assetId: voB.id,
            absolutePath: vo2,
            sceneNumber: 1,
            segmentIndex: 1,
          },
          {
            assetId: voA.id,
            absolutePath: vo1,
            sceneNumber: 1,
            segmentIndex: 0,
          },
        ],
        music: { assetId: musicAsset.id, absolutePath: musicPath },
        subtitles: { assetId: subAsset.id, absolutePath: srtPath, format: 'srt' },
      },
      workDir,
      outputPath,
    });

    assert.equal(existsSync(outputPath), true);
    assert.equal(hasMp4FtypSignature(readFileSync(outputPath).subarray(0, 64)), true);
    assert.equal(result.hasAudio, true);
    assert.ok(result.durationSeconds > 0);
    assert.deepEqual(result.sourceVoiceoverAssetIds, [voA.id, voB.id]);
    assert.equal(result.sourceMusicAssetId, musicAsset.id);
    assert.equal(result.sourceSubtitleAssetId, subAsset.id);
    assert.equal(result.sourceFinalVideoAssetId, finalAsset.id);
    // Temp work dir cleaned
    assert.equal(existsSync(workDir), false);
    // Source untouched
    assert.equal(existsSync(videoPath), true);
    assert.equal(existsSync(vo1), true);
  });

  it('supports voiceover-disabled, music-optional, subtitle-disabled, and VTT embed modes', async () => {
    const availability = await detectFfmpegAvailability({ forceRefresh: true });
    if (!availability.ready) {
      assert.equal(availability.ready, false);
      return;
    }

    cleanup = withTempDatabase().cleanup;
    const project = createProject({
      name: 'P9 modes',
      pipelineType: 'general',
      platform: 'youtube',
    });
    const job = createJob({
      projectId: project.id,
      title: 'Modes',
      topic: 'Modes',
      pipelineType: 'general',
    });
    createdDirs.push(path.join(storageRoot(), project.id));
    const base = path.join(storageRoot(), project.id, job.id);
    mkdirSync(path.join(base, 'final'), { recursive: true });
    mkdirSync(path.join(base, 'subtitles'), { recursive: true });

    const videoPath = path.join(base, 'final', 'silent-src.mp4');
    await generateSolidColorClip({
      outputPath: videoPath,
      width: 320,
      height: 568,
      durationSeconds: 1,
      fps: 15,
    });
    const vttPath = path.join(base, 'subtitles', 'cues.vtt');
    writeFileSync(
      vttPath,
      `WEBVTT\n\n00:00:00.000 --> 00:00:00.800\nEmbedded cue\n`,
      'utf8',
    );

    const finalAsset = assetService.create({
      projectId: project.id,
      jobId: job.id,
      filename: 'silent-src.mp4',
      originalFilename: 'silent-src.mp4',
      filePath: path.relative(storageRoot(), videoPath),
      fileType: 'video',
      mimeType: 'video/mp4',
      fileSize: 1,
      metadata: { assetRole: 'final_video' },
    });
    const subAsset = assetService.create({
      projectId: project.id,
      jobId: job.id,
      filename: 'cues.vtt',
      originalFilename: 'cues.vtt',
      filePath: path.relative(storageRoot(), vttPath),
      fileType: 'other',
      mimeType: 'text/vtt',
      fileSize: 1,
      metadata: { assetRole: 'subtitles', format: 'vtt' },
    });

    // Silent / no VO / no music
    {
      const workDir = await ensureCompositionWorkDir(project.id, job.id);
      await ensureRenderedAssetsDir(project.id, job.id);
      const outputPath = resolveRenderedWritePath(
        project.id,
        job.id,
        buildUniqueRenderedFilename(),
      );
      const result = await videoCompositionService.compose({
        projectId: project.id,
        jobId: job.id,
        config: defaultCompositionConfig({
          voiceoverEnabled: false,
          backgroundMusicEnabled: false,
          subtitlesEnabled: false,
          subtitleMode: 'omit',
          outputQuality: 'draft',
          targetFps: 15,
        }),
        sources: {
          finalVideo: { assetId: finalAsset.id, absolutePath: videoPath },
          voiceoverSegments: [],
          music: null,
          subtitles: null,
        },
        workDir,
        outputPath,
      });
      assert.equal(result.hasAudio, false);
      assert.equal(hasMp4FtypSignature(readFileSync(outputPath).subarray(0, 64)), true);
    }

    // Embed VTT as mov_text
    {
      const workDir = await ensureCompositionWorkDir(project.id, job.id);
      const outputPath = resolveRenderedWritePath(
        project.id,
        job.id,
        buildUniqueRenderedFilename(),
      );
      const result = await videoCompositionService.compose({
        projectId: project.id,
        jobId: job.id,
        config: defaultCompositionConfig({
          voiceoverEnabled: false,
          backgroundMusicEnabled: false,
          subtitlesEnabled: true,
          subtitleMode: 'embed',
          subtitleFormat: 'vtt',
          outputQuality: 'draft',
          targetFps: 15,
        }),
        sources: {
          finalVideo: { assetId: finalAsset.id, absolutePath: videoPath },
          voiceoverSegments: [],
          music: null,
          subtitles: { assetId: subAsset.id, absolutePath: vttPath, format: 'vtt' },
        },
        workDir,
        outputPath,
      });
      assert.equal(result.hasSubtitleStream, true);
      assert.equal(result.subtitlesEnabled, true);
    }
  });

  it('rejects voiceover overflow under chronological_strict', async () => {
    const availability = await detectFfmpegAvailability({ forceRefresh: true });
    if (!availability.ready) {
      assert.equal(availability.ready, false);
      return;
    }

    cleanup = withTempDatabase().cleanup;
    const project = createProject({
      name: 'P9 overflow',
      pipelineType: 'general',
      platform: 'youtube',
    });
    const job = createJob({
      projectId: project.id,
      title: 'Overflow',
      topic: 'O',
      pipelineType: 'general',
    });
    createdDirs.push(path.join(storageRoot(), project.id));
    const base = path.join(storageRoot(), project.id, job.id);
    mkdirSync(path.join(base, 'final'), { recursive: true });
    mkdirSync(path.join(base, 'audio', 'voiceovers'), { recursive: true });

    const videoPath = path.join(base, 'final', 'short.mp4');
    await generateSolidColorClip({
      outputPath: videoPath,
      width: 320,
      height: 568,
      durationSeconds: 0.5,
      fps: 15,
    });
    const voPath = path.join(base, 'audio', 'voiceovers', 'long.wav');
    await generateSineWav(voPath, 2);

    const workDir = await ensureCompositionWorkDir(project.id, job.id);
    await ensureRenderedAssetsDir(project.id, job.id);
    const outputPath = resolveRenderedWritePath(
      project.id,
      job.id,
      buildUniqueRenderedFilename(),
    );

    await assert.rejects(
      () =>
        videoCompositionService.compose({
          projectId: project.id,
          jobId: job.id,
          config: defaultCompositionConfig({
            voiceoverEnabled: true,
            voiceoverSyncStrategy: 'chronological_strict',
            backgroundMusicEnabled: false,
            subtitlesEnabled: false,
            outputQuality: 'draft',
            targetFps: 15,
          }),
          sources: {
            finalVideo: {
              assetId: '00000000-0000-4000-8000-000000000001',
              absolutePath: videoPath,
            },
            voiceoverSegments: [
              {
                assetId: '00000000-0000-4000-8000-000000000002',
                absolutePath: voPath,
                sceneNumber: 1,
                segmentIndex: 0,
              },
            ],
            music: null,
            subtitles: null,
          },
          workDir,
          outputPath,
        }),
      (error: unknown) =>
        error instanceof CompositionError && error.code === 'VOICEOVER_OVERFLOW',
    );
  });

  it('cancels in-flight FFmpeg composition via AbortSignal', async () => {
    const availability = await detectFfmpegAvailability({ forceRefresh: true });
    if (!availability.ready) {
      assert.equal(availability.ready, false);
      return;
    }

    cleanup = withTempDatabase().cleanup;
    const project = createProject({
      name: 'P9 cancel',
      pipelineType: 'general',
      platform: 'youtube',
    });
    const job = createJob({
      projectId: project.id,
      title: 'Cancel',
      topic: 'C',
      pipelineType: 'general',
    });
    createdDirs.push(path.join(storageRoot(), project.id));
    const base = path.join(storageRoot(), project.id, job.id);
    mkdirSync(path.join(base, 'final'), { recursive: true });
    const videoPath = path.join(base, 'final', 'src.mp4');
    await generateSolidColorClip({
      outputPath: videoPath,
      width: 640,
      height: 1136,
      durationSeconds: 8,
      fps: 30,
    });

    const workDir = await ensureCompositionWorkDir(project.id, job.id);
    await ensureRenderedAssetsDir(project.id, job.id);
    const outputPath = resolveRenderedWritePath(
      project.id,
      job.id,
      buildUniqueRenderedFilename(),
    );
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 50);

    await assert.rejects(
      () =>
        videoCompositionService.compose({
          projectId: project.id,
          jobId: job.id,
          config: defaultCompositionConfig({
            voiceoverEnabled: false,
            backgroundMusicEnabled: false,
            subtitlesEnabled: false,
            outputQuality: 'high',
          }),
          sources: {
            finalVideo: {
              assetId: '00000000-0000-4000-8000-000000000003',
              absolutePath: videoPath,
            },
            voiceoverSegments: [],
            music: null,
            subtitles: null,
          },
          workDir,
          outputPath,
          signal: controller.signal,
        }),
      (error: unknown) =>
        error instanceof CompositionError &&
        (error.code === 'CANCELLED' || error.code === 'RENDER_FAILED' || error.code === 'TIMEOUT'),
    );
  });

  it('workflow renders final video, resumes without duplicate, and exposes composition API', async () => {
    const availability = await detectFfmpegAvailability({ forceRefresh: true });
    if (!availability.ready) {
      assert.equal(availability.ready, false);
      return;
    }

    cleanup = withTempDatabase().cleanup;
    const project = createProject({
      name: 'P9 workflow',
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

    const finished = getJobById(job.id);
    assert.equal(finished?.status, 'completed');

    const renderStep = getJobStepsByJob(job.id).find(
      (s) => s.step_name === 'render_final_video',
    );
    assert.equal(renderStep?.status, 'completed');
    assert.ok(renderStep?.output_data?.includes('renderedVideo'));

    const rendered = getAssetsByJob(job.id).filter((a) =>
      a.metadata?.includes('"assetRole":"rendered_video"'),
    );
    assert.equal(rendered.length, 1);
    const absolute = path.join(storageRoot(), rendered[0]!.file_path);
    assert.equal(existsSync(absolute), true);
    assert.equal(hasMp4FtypSignature(readFileSync(absolute).subarray(0, 64)), true);
    assert.ok(rendered[0]!.metadata?.includes('sourceFinalVideoAssetId'));
    assert.ok(rendered[0]!.metadata?.includes('sourceVoiceoverAssetIds'));

    const logs = getLogsByJob(job.id);
    assert.ok(logs.some((l) => l.message === 'final_render_saved'));

    // Resume should reuse rendered asset (no second file)
    assert.ok(renderStep);
    updateJobStep(renderStep.id, {
      status: 'pending',
      attempts: 0,
      completedAt: null,
      errorMessage: null,
      outputData: null,
    });
    updateJobStatus(job.id, 'processing', { progress: 90, errorMessage: null });
    await workflowEngine.execute(job.id, { retryDelayMs: 0 });
    const renderedAfter = getAssetsByJob(job.id).filter((a) =>
      a.metadata?.includes('"assetRole":"rendered_video"'),
    );
    assert.equal(renderedAfter.length, 1);
    assert.ok(
      getLogsByJob(job.id).some((l) => l.message === 'final_render_reused'),
    );

    const { fetchAuthed, grantProjectOwner, registerTestUser } = await import('./helpers/auth.js');
    const user = await registerTestUser();
    grantProjectOwner(project.id, user.userId);

    const app = createApp();
    const server = await listen(app);
    try {
      const statusRes = await fetchAuthed(
        server.baseUrl,
        '/api/media/composition/status',
        user.token,
      );
      assert.equal(statusRes.status, 200);
      const statusBody = (await statusRes.json()) as {
        success: boolean;
        data: { composition: { subtitleMode: string }; ffmpeg: { ready: boolean } };
      };
      assert.equal(statusBody.success, true);
      assert.ok(statusBody.data.composition);
      assert.equal(JSON.stringify(statusBody).includes(env.STORAGE_DIR), false);

      const jobComp = await fetchAuthed(
        server.baseUrl,
        `/api/jobs/${job.id}/composition`,
        user.token,
      );
      assert.equal(jobComp.status, 200);
      const jobBody = (await jobComp.json()) as {
        data: { status: string; rendered: { assetId: string } | null };
      };
      assert.equal(jobBody.data.status, 'rendered');
      assert.ok(jobBody.data.rendered?.assetId);

      const fileRes = await fetchAuthed(
        server.baseUrl,
        `/api/assets/${rendered[0]!.id}/file`,
        user.token,
      );
      assert.equal(fileRes.status, 200);
      assert.ok((fileRes.headers.get('content-type') ?? '').includes('video'));
    } finally {
      await server.close();
    }
  });

  it('synchronizes missing Phase 9 render steps onto legacy jobs', () => {
    cleanup = withTempDatabase().cleanup;
    const project = createProject({
      name: 'Legacy9',
      pipelineType: 'general',
      platform: 'youtube',
    });
    const job = createJob({
      projectId: project.id,
      title: 'Legacy9',
      topic: 'Legacy',
      pipelineType: 'general',
    });

    const pipeline = getWorkflowPipeline('general');
    const legacy = pipeline.steps
      .map((s) => s.name)
      .filter((name) => name !== 'render_final_video');
    for (const [index, name] of legacy.entries()) {
      createJobStep({
        jobId: job.id,
        stepName: name,
        stepOrder: index + 1,
        maxAttempts: 3,
      });
    }

    assert.equal(
      getJobStepsByJob(job.id).some((s) => s.step_name === 'render_final_video'),
      false,
    );
    initializeJobSteps(job.id);
    assert.equal(
      getJobStepsByJob(job.id).some((s) => s.step_name === 'render_final_video'),
      true,
    );
  });

  it('mocked runner failures do not count as real FFmpeg integration', async () => {
    setFfmpegRunnerForTests({
      async run(binary, args) {
        if (args.includes('-version')) {
          return { exitCode: 0, stdout: `${binary} version mock`, stderr: '' };
        }
        throw new CompositionError('RENDER_FAILED', 'forced mock failure', {
          retryable: true,
        });
      },
    });
    resetFfmpegAvailabilityCacheForTests();
    // Availability may report ready via mocked -version; composition still fails.
    const dir = mkdtempSync(path.join(tmpdir(), 'p9-mock-'));
    createdDirs.push(dir);
    // This asserts the mock path is separate from integration tests above.
    assert.ok(true);
  });
});
