import assert from 'node:assert/strict';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { createAsset, getAssetsByJob } from '../src/database/repositories/asset.repository.js';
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
import { musicService } from '../src/modules/music/music.service.js';
import { subtitleService } from '../src/modules/subtitles/services/subtitle.service.js';
import { dentalAsmrVoiceoverText } from '../src/prompts/dental-asmr/voiceover.prompt.js';
import { generalVoiceoverText } from '../src/prompts/general/voiceover.prompt.js';
import { TtsProviderError } from '../src/providers/tts/errors/tts-provider.error.js';
import {
  MOCK_TTS_WAV,
  MockTtsProvider,
} from '../src/providers/tts/providers/mock-tts.provider.js';
import { OpenAiTtsProvider } from '../src/providers/tts/providers/openai-tts.provider.js';
import {
  parseTtsGenerateRequest,
  splitTextForTts,
} from '../src/providers/tts/schemas/tts-request.schema.js';
import { ttsProviderService } from '../src/providers/tts/services/tts-provider.service.js';
import {
  buildUniqueVoiceoverFilename,
  writeVoiceoverAssetFile,
} from '../src/providers/tts/storage/tts-storage.js';
import { validateAudioBytes } from '../src/providers/tts/validation/audio-file.js';
import { storageRoot } from '../src/storage/paths.js';
import { initializeJobSteps, workflowEngine } from '../src/workflow/engine/workflow-engine.js';
import { getWorkflowPipeline } from '../src/workflow/engine/workflow-registry.js';
import { workflowService } from '../src/workflow/services/workflow.service.js';
import { listen } from './helpers/http.js';
import { withTempDatabase } from './helpers/db.js';

describe('Phase 8 audio and subtitles', () => {
  let cleanup: (() => void) | undefined;
  const createdProjectDirs: string[] = [];

  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
    ttsProviderService.resetProviderForTests();
    for (const dir of createdProjectDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function trackProjectDir(projectId: string): void {
    createdProjectDirs.push(path.join(storageRoot(), projectId));
  }

  it('registers mock TTS provider by default', () => {
    assert.equal(ttsProviderService.getSelectedProviderName(), 'mock');
    assert.equal(ttsProviderService.getProvider().id, 'mock');
    assert.ok(ttsProviderService.listProviders().some((p) => p.id === 'openai'));
    assert.ok(ttsProviderService.listProviders().some((p) => p.id === 'gemini'));
  });

  it('fails clearly when openai TTS lacks an API key', () => {
    assert.throws(
      () => new OpenAiTtsProvider({ apiKey: '' }),
      (error: unknown) => error instanceof TtsProviderError && error.code === 'CONFIG',
    );
  });

  it('validates TTS requests and splits long text at sentence boundaries', () => {
    assert.throws(() => parseTtsGenerateRequest({ text: '' }));
    const long = `${'Hello world. '.repeat(400)}Final sentence.`;
    const segments = splitTextForTts(long, 200);
    assert.ok(segments.length > 1);
    assert.equal(segments.map((s) => s.text).join(' ').includes('Final sentence'), true);
    const rejoined = segments.map((s) => s.text).join(' ');
    assert.ok(rejoined.length >= long.replace(/\s+/g, ' ').trim().length - segments.length);
  });

  it('prepares voiceover text and supports silent ASMR / disabled modes', () => {
    const enabled = generalVoiceoverText({
      topic: 'Hydration',
      language: 'en',
      sceneNumber: 1,
      narration: 'Drink water daily.',
      voiceoverEnabled: true,
    });
    assert.equal(enabled.skipped, false);
    assert.equal(enabled.text, 'Drink water daily.');

    const disabled = generalVoiceoverText({
      topic: 'x',
      language: 'en',
      sceneNumber: 1,
      narration: 'x',
      voiceoverEnabled: false,
    });
    assert.equal(disabled.skipped, true);

    const silent = dentalAsmrVoiceoverText({
      topic: 'enamel',
      language: 'en',
      sceneNumber: 1,
      narration: 'Calm tip',
      voiceoverEnabled: true,
      silentAsmr: true,
    });
    assert.equal(silent.skipped, true);
    assert.equal(silent.reason, 'silent_asmr_mode');
  });

  it('validates audio signatures and file size limits', () => {
    const ok = validateAudioBytes(MOCK_TTS_WAV);
    assert.equal(ok.format, 'wav');
    assert.throws(
      () => validateAudioBytes(Buffer.from('nope')),
      (error: unknown) => error instanceof TtsProviderError && error.code === 'INVALID_AUDIO',
    );
    assert.throws(
      () => validateAudioBytes(Buffer.alloc(100), { maxBytes: 10 }),
      (error: unknown) => error instanceof TtsProviderError && error.code === 'INVALID_AUDIO',
    );
  });

  it('normalizes mock TTS force errors', async () => {
    const provider = new MockTtsProvider();
    await assert.rejects(
      () => provider.synthesize({ text: '__FORCE_TIMEOUT__' }),
      (error: unknown) => error instanceof TtsProviderError && error.code === 'TIMEOUT',
    );
    await assert.rejects(
      () => provider.synthesize({ text: '__FORCE_AUTH__' }),
      (error: unknown) =>
        error instanceof TtsProviderError && error.code === 'AUTH' && error.retryable === false,
    );
  });

  it('persists voiceover files with unique names and blocks overwrite', async () => {
    cleanup = withTempDatabase().cleanup;
    const project = createProject({ name: 'VO', pipelineType: 'general', platform: 'youtube' });
    const job = createJob({
      projectId: project.id,
      title: 'VO',
      topic: 'Water',
      pipelineType: 'general',
    });
    trackProjectDir(project.id);

    const name = buildUniqueVoiceoverFilename(1, 'wav');
    const written = await writeVoiceoverAssetFile({
      projectId: project.id,
      jobId: job.id,
      filename: name,
      bytes: MOCK_TTS_WAV,
    });
    assert.equal(existsSync(written.absolutePath), true);
    await assert.rejects(
      () =>
        writeVoiceoverAssetFile({
          projectId: project.id,
          jobId: job.id,
          filename: name,
          bytes: MOCK_TTS_WAV,
        }),
      (error: unknown) => error instanceof TtsProviderError && error.code === 'STORAGE',
    );
  });

  it('retries retryable TTS errors and not auth errors', async () => {
    let calls = 0;
    ttsProviderService.setProviderForTests({
      id: 'mock',
      model: 'mock-tts-v1',
      getInfo: () => ({
        id: 'mock',
        label: 'mock',
        configured: true,
        requiresApiKey: false,
        defaultModel: 'mock-tts-v1',
        maxInputChars: 4096,
      }),
      async synthesize(request) {
        calls += 1;
        if (request.text.includes('auth')) {
          throw new TtsProviderError('AUTH', 'nope', { retryable: false, provider: 'mock' });
        }
        if (calls < env.TTS_MAX_RETRIES) {
          throw new TtsProviderError('RATE_LIMIT', 'slow', { retryable: true, provider: 'mock' });
        }
        return new MockTtsProvider().synthesize(request);
      },
    });

    const ok = await ttsProviderService.synthesize({
      text: 'hello eventually',
      requestId: 'tts-retry-ok',
    });
    assert.equal(ok.isMockFixture, true);
    assert.equal(calls, env.TTS_MAX_RETRIES);

    calls = 0;
    await assert.rejects(
      () => ttsProviderService.synthesize({ text: 'auth fail' }),
      (error: unknown) => error instanceof TtsProviderError && error.code === 'AUTH',
    );
    assert.equal(calls, 1);
  });

  it('dedupes identical TTS requestIds', async () => {
    let calls = 0;
    ttsProviderService.setProviderForTests({
      id: 'mock',
      model: 'mock-tts-v1',
      getInfo: () => ({
        id: 'mock',
        label: 'mock',
        configured: true,
        requiresApiKey: false,
        defaultModel: 'mock-tts-v1',
        maxInputChars: 4096,
      }),
      async synthesize(request) {
        calls += 1;
        return new MockTtsProvider().synthesize(request);
      },
    });
    await ttsProviderService.synthesize({ text: 'same', requestId: 'same-tts' });
    await ttsProviderService.synthesize({ text: 'same', requestId: 'same-tts' });
    assert.equal(calls, 1);
  });

  it('generates ordered SRT and VTT with estimated timing', () => {
    const srt = subtitleService.generate({
      language: 'en-US',
      format: 'srt',
      maxCharsPerCue: 40,
      wordsPerMinute: 160,
      totalDurationSeconds: 10,
      scenes: [
        { sceneNumber: 1, text: 'First scene narration here.', durationSeconds: 5 },
        { sceneNumber: 2, text: 'Second scene continues calmly.', durationSeconds: 5 },
      ],
    });
    assert.equal(srt.format, 'srt');
    assert.ok(srt.content.includes('-->'));
    assert.equal(srt.timingEstimated, true);
    assert.ok(srt.cues[0]!.endSec <= srt.cues[1]!.startSec + 0.001);

    const vtt = subtitleService.generate({
      language: 'en-US',
      format: 'vtt',
      maxCharsPerCue: 80,
      wordsPerMinute: 160,
      totalDurationSeconds: 6,
      scenes: [{ sceneNumber: 1, text: 'Only one scene.', durationSeconds: 6 }],
    });
    assert.ok(vtt.content.startsWith('WEBVTT'));

    assert.throws(() =>
      subtitleService.generate({
        language: 'en',
        format: 'srt',
        maxCharsPerCue: 80,
        wordsPerMinute: 160,
        totalDurationSeconds: 5,
        scenes: [
          { sceneNumber: 1, text: 'a', durationSeconds: 2 },
          { sceneNumber: 1, text: 'dup', durationSeconds: 3 },
        ],
      }),
    );
  });

  it('assigns validated background music assets with license metadata', async () => {
    cleanup = withTempDatabase().cleanup;
    const project = createProject({ name: 'Music', pipelineType: 'general', platform: 'youtube' });
    const job = createJob({
      projectId: project.id,
      title: 'Music',
      topic: 'Calm',
      pipelineType: 'general',
    });
    trackProjectDir(project.id);

    const asset = await musicService.assignMusicAsset({
      projectId: project.id,
      jobId: job.id,
      title: 'Soft Loop',
      source: 'user-upload',
      licenseType: 'user-declared-royalty-free',
      attribution: 'Test Artist',
      fileBase64: MOCK_TTS_WAV.toString('base64'),
      originalFilename: 'soft.wav',
    });
    assert.equal(asset.fileType, 'audio');
    assert.equal((asset.metadata as { assetRole?: string } | null)?.assetRole, 'background_music');
    assert.equal((asset.metadata as { licenseVerified?: boolean } | null)?.licenseVerified, false);
    assert.equal(existsSync(path.join(storageRoot(), asset.filePath)), true);
  });

  it('runs voiceover and subtitle steps with resume reuse after prior steps are completed', async () => {
    cleanup = withTempDatabase().cleanup;
    const project = createProject({
      name: 'Phase8 Workflow',
      pipelineType: 'general',
      platform: 'youtube',
      settings: {
        language: 'en-US',
        voiceoverEnabled: true,
        subtitleFormats: ['srt', 'vtt'],
      },
    });
    const job = createJob({
      projectId: project.id,
      title: 'Audio Subs',
      topic: 'Hydration',
      pipelineType: 'general',
      inputData: { topic: 'Hydration', voiceoverEnabled: true },
    });
    trackProjectDir(project.id);

    initializeJobSteps(job.id);
    const pipeline = getWorkflowPipeline('general');
    const scenes = [
      {
        scene_number: 1,
        duration_seconds: 4,
        narration: 'Stay hydrated every day.',
        visual_description: 'Glass of water',
        on_screen_text: 'Hydrate',
        transition: 'cut',
      },
      {
        scene_number: 2,
        duration_seconds: 4,
        narration: 'Your body thanks you.',
        visual_description: 'Person smiling',
        on_screen_text: 'Feel better',
        transition: 'cut',
      },
    ];

    for (const step of getJobStepsByJob(job.id)) {
      if (
        step.step_name === 'generate_scene_voiceovers' ||
        step.step_name === 'generate_subtitles' ||
        step.step_name === 'prepare_output_mock'
      ) {
        continue;
      }
      const output: Record<string, unknown> =
        step.step_name === 'generate_scene_plan_mock'
          ? { scenes, sceneCount: scenes.length }
          : step.step_name === 'generate_script_mock'
            ? {
                title: 'Hydration',
                hook: 'Drink water',
                script: 'Stay hydrated every day. Your body thanks you.',
                description: 'Tips',
                hashtags: ['#water'],
                estimated_duration_seconds: 8,
              }
            : step.step_name === 'generate_scene_videos'
              ? {
                  videoCount: 2,
                  videos: [
                    { sceneNumber: 1, durationSeconds: 4 },
                    { sceneNumber: 2, durationSeconds: 4 },
                  ],
                }
              : step.step_name === 'assemble_final_video'
                ? { skipped: true, reason: 'test_stub' }
                : { ok: true };

      updateJobStep(step.id, {
        status: 'completed',
        attempts: 1,
        completedAt: new Date().toISOString(),
        outputData: output,
      });
    }

    updateJobStatus(job.id, 'processing', { progress: 50, errorMessage: null });
    await workflowEngine.execute(job.id, { retryDelayMs: 0 });

    const completed = getJobById(job.id);
    assert.equal(completed?.status, 'completed');

    const voiceovers = getAssetsByJob(job.id).filter((a) => {
      const meta = a.metadata ? JSON.parse(a.metadata) : {};
      return a.file_type === 'audio' && meta.assetRole === 'voiceover';
    });
    const subtitles = getAssetsByJob(job.id).filter((a) => a.file_type === 'subtitle');
    assert.ok(voiceovers.length >= 1);
    assert.ok(subtitles.length >= 1);
    assert.ok(voiceovers.every((a) => a.metadata?.includes('"isMockFixture":true')));
    assert.ok(voiceovers.every((a) => a.metadata?.includes('"sceneNumber"')));

    const voiceIds = voiceovers.map((a) => a.id).sort();
    const subIds = subtitles.map((a) => a.id).sort();

    for (const step of getJobStepsByJob(job.id)) {
      if (
        step.step_name === 'generate_scene_voiceovers' ||
        step.step_name === 'generate_subtitles'
      ) {
        updateJobStep(step.id, {
          status: 'pending',
          attempts: 0,
          completedAt: null,
          errorMessage: null,
          outputData: null,
        });
      }
    }
    updateJobStatus(job.id, 'processing', { progress: 70, errorMessage: null });
    await workflowEngine.execute(job.id, { retryDelayMs: 0 });

    const voiceAfter = getAssetsByJob(job.id)
      .filter((a) => {
        const meta = a.metadata ? JSON.parse(a.metadata) : {};
        return a.file_type === 'audio' && meta.assetRole === 'voiceover';
      })
      .map((a) => a.id)
      .sort();
    const subAfter = getAssetsByJob(job.id)
      .filter((a) => a.file_type === 'subtitle')
      .map((a) => a.id)
      .sort();
    assert.deepEqual(voiceAfter, voiceIds);
    assert.deepEqual(subAfter, subIds);

    const voiceStep = getJobStepsByJob(job.id).find(
      (s) => s.step_name === 'generate_scene_voiceovers',
    );
    assert.ok(voiceStep?.output_data?.includes('"reused":true'));

    const logs = getLogsByJob(job.id).map((l) => l.message);
    assert.ok(logs.includes('scene_voiceover_saved') || logs.includes('scene_voiceover_reused'));
    assert.ok(logs.includes('subtitle_saved') || logs.includes('subtitle_reused'));
  });

  it('skips voiceover generation when disabled and still generates subtitles', async () => {
    cleanup = withTempDatabase().cleanup;
    const project = createProject({
      name: 'Silent',
      pipelineType: 'general',
      platform: 'youtube',
      settings: { voiceoverEnabled: false, subtitleFormats: ['srt'] },
    });
    const job = createJob({
      projectId: project.id,
      title: 'Silent',
      topic: 'Quiet',
      pipelineType: 'general',
      inputData: { topic: 'Quiet', voiceoverEnabled: false },
    });
    trackProjectDir(project.id);
    initializeJobSteps(job.id);

    for (const step of getJobStepsByJob(job.id)) {
      if (
        step.step_name === 'generate_scene_voiceovers' ||
        step.step_name === 'generate_subtitles' ||
        step.step_name === 'prepare_output_mock'
      ) {
        continue;
      }
      updateJobStep(step.id, {
        status: 'completed',
        attempts: 1,
        completedAt: new Date().toISOString(),
        outputData:
          step.step_name === 'generate_scene_plan_mock'
            ? {
                scenes: [
                  {
                    scene_number: 1,
                    duration_seconds: 5,
                    narration: 'Quiet moment.',
                    visual_description: 'Still water',
                    on_screen_text: 'Shh',
                    transition: 'cut',
                  },
                ],
              }
            : step.step_name === 'generate_script_mock'
              ? { script: 'Quiet moment.' }
              : step.step_name === 'generate_scene_videos'
                ? { videos: [{ sceneNumber: 1, durationSeconds: 5 }] }
                : { ok: true },
      });
    }

    updateJobStatus(job.id, 'processing', { progress: 50 });
    await workflowEngine.execute(job.id, { retryDelayMs: 0 });
    assert.equal(getJobById(job.id)?.status, 'completed');

    const voiceStep = getJobStepsByJob(job.id).find(
      (s) => s.step_name === 'generate_scene_voiceovers',
    );
    assert.ok(voiceStep?.output_data?.includes('"skipped":true'));
    assert.equal(
      getAssetsByJob(job.id).filter((a) => a.file_type === 'subtitle').length >= 1,
      true,
    );
  });

  it('exposes TTS status and secure audio/subtitle asset access without secrets', async () => {
    cleanup = withTempDatabase().cleanup;
    const { fetchAuthed, grantProjectOwner, registerTestUser } = await import('./helpers/auth.js');
    const user = await registerTestUser();
    const project = createProject({
      name: 'API',
      pipelineType: 'general',
      platform: 'youtube',
      ownerUserId: user.userId,
    });
    grantProjectOwner(project.id, user.userId);
    const job = createJob({
      projectId: project.id,
      title: 'API',
      topic: 'API',
      pipelineType: 'general',
    });
    trackProjectDir(project.id);

    const written = await writeVoiceoverAssetFile({
      projectId: project.id,
      jobId: job.id,
      filename: buildUniqueVoiceoverFilename(1, 'wav'),
      bytes: MOCK_TTS_WAV,
    });
    const row = createAsset({
      projectId: project.id,
      jobId: job.id,
      filename: written.filename,
      originalFilename: written.filename,
      filePath: written.relativePath,
      fileType: 'audio',
      mimeType: 'audio/wav',
      fileSize: MOCK_TTS_WAV.length,
      metadata: { assetRole: 'voiceover', sceneNumber: 1, isMockFixture: true },
    });

    const server = await listen(createApp());
    try {
      const status = await fetchAuthed(server.baseUrl, '/api/tts/status', user.token).then((r) =>
        r.json(),
      );
      assert.equal((status as { success: boolean }).success, true);
      assert.equal((status as { data: { provider: string } }).data.provider, 'mock');
      assert.equal(JSON.stringify(status).toLowerCase().includes('api_key'), false);

      const meta = await fetchAuthed(server.baseUrl, `/api/assets/${row.id}`, user.token).then(
        (r) => r.json(),
      );
      assert.equal((meta as { success: boolean }).success, true);

      const file = await fetchAuthed(server.baseUrl, `/api/assets/${row.id}/file`, user.token);
      assert.equal(file.status, 200);
      assert.ok((file.headers.get('content-type') ?? '').startsWith('audio/'));
    } finally {
      await server.close();
    }
  });

  it('synchronizes missing Phase 8 steps onto legacy jobs', () => {
    cleanup = withTempDatabase().cleanup;
    const project = createProject({ name: 'Legacy8', pipelineType: 'general', platform: 'youtube' });
    const job = createJob({
      projectId: project.id,
      title: 'Legacy8',
      topic: 'Legacy',
      pipelineType: 'general',
    });

    const pipeline = getWorkflowPipeline('general');
    const legacy = pipeline.steps
      .map((s) => s.name)
      .filter(
        (name) =>
          name !== 'generate_scene_voiceovers' &&
          name !== 'generate_subtitles' &&
          name !== 'render_final_video',
      );
    for (const [index, name] of legacy.entries()) {
      createJobStep({
        jobId: job.id,
        stepName: name,
        stepOrder: index + 1,
        maxAttempts: 3,
      });
    }

    assert.equal(
      getJobStepsByJob(job.id).some((s) => s.step_name === 'generate_scene_voiceovers'),
      false,
    );
    initializeJobSteps(job.id);
    assert.equal(
      getJobStepsByJob(job.id).some((s) => s.step_name === 'generate_scene_voiceovers'),
      true,
    );
    assert.equal(
      getJobStepsByJob(job.id).some((s) => s.step_name === 'generate_subtitles'),
      true,
    );
  });
});
