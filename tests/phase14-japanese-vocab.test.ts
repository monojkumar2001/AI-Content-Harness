import assert from 'node:assert/strict';
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { createAsset } from '../src/database/repositories/asset.repository.js';
import { createJob } from '../src/database/repositories/job.repository.js';
import { createProject } from '../src/database/repositories/project.repository.js';
import { getLogsByJob } from '../src/database/repositories/workflow-log.repository.js';
import { listSubtitleSegmentsByJob } from '../src/database/repositories/subtitle-segment.repository.js';
import { detectFfmpegAvailability, generateSolidColorClip } from '../src/media/ffmpeg/index.js';
import { storageRoot } from '../src/storage/paths.js';
import { getWorkflowPipeline } from '../src/workflow/engine/workflow-registry.js';
import { applyVocabGuardrail } from '../src/workflow/pipelines/japanese-vocab/guardrail.js';
import { selectTopCandidates } from '../src/workflow/pipelines/japanese-vocab/ranking.js';
import {
  buildSubtitleIndexStep,
  guardrailCheckStep,
  ingestUploadedClipsStep,
  japaneseVocabValidateInputStep,
  rankCandidatesStep,
  renderBundaiTemplateStep,
} from '../src/workflow/pipelines/japanese-vocab/steps.js';
import type { WorkflowContext } from '../src/workflow/types/workflow.types.js';
import { withTempDatabase } from './helpers/db.js';

function contextFor(
  project: ReturnType<typeof createProject>,
  job: ReturnType<typeof createJob>,
  previousOutputs: Record<string, Record<string, unknown>> = {},
): WorkflowContext {
  return {
    job,
    project,
    inputData: JSON.parse(job.input_data) as Record<string, unknown>,
    previousOutputs,
    currentStepName: 'validate_input',
    stepOrder: 1,
    totalSteps: 9,
    completedSteps: 0,
    progress: 0,
    cancellationRequested: false,
  };
}

describe('Phase 14 japanese-vocab pipeline', () => {
  let cleanup: (() => void) | undefined;
  const createdDirs: string[] = [];

  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
    for (const dir of createdDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('registers workflow steps in the specified order', () => {
    const pipeline = getWorkflowPipeline('japanese-vocab');
    assert.deepEqual(
      pipeline.steps.map((step) => step.name),
      [
        'validate_input',
        'ingest_uploaded_clips',
        'build_subtitle_index',
        'rank_candidates',
        'guardrail_check',
        'render_bundai_template',
        'assemble',
        'compose',
        'review',
      ],
    );
  });

  it('ranks useful clips and rejects mismatched spoken forms', () => {
    const card = {
      targetWord: '食べる',
      romaji: 'taberu',
      meaning: 'to eat',
      hiragana: 'たべる',
      kanji: '食べる',
    };
    const segments = [
      {
        id: 'a',
        project_id: 'p',
        asset_id: 'v1',
        job_id: 'j',
        text: '今日は寿司を食べる',
        start_seconds: 1,
        end_seconds: 3,
        language: 'ja',
        source: 'job_cues' as const,
        created_at: new Date().toISOString(),
      },
      {
        id: 'b',
        project_id: 'p',
        asset_id: 'v1',
        job_id: 'j',
        text: '電車が遅れた',
        start_seconds: 4,
        end_seconds: 6,
        language: 'ja',
        source: 'job_cues' as const,
        created_at: new Date().toISOString(),
      },
    ];
    const ranked = selectTopCandidates(segments, card, 50);
    assert.equal(ranked[0]?.segmentId, 'a');
    const guarded = applyVocabGuardrail(ranked, card, 5);
    assert.equal(guarded.accepted.length, 1);
    assert.equal(guarded.rejected.length, 1);
    assert.match(guarded.rejected[0]?.reason ?? '', /does not contain target form/);
  });

  it('indexes owned cues, ranks, and guardrails without paid providers', async () => {
    const availability = await detectFfmpegAvailability({ forceRefresh: true });
    if (!availability.ready) {
      assert.equal(availability.ready, false);
      return;
    }

    cleanup = withTempDatabase().cleanup;
    const project = createProject({
      name: 'Bundai',
      pipelineType: 'japanese-vocab',
      platform: 'instagram',
    });
    const job = createJob({
      projectId: project.id,
      title: 'taberu reel',
      topic: '食べる',
      pipelineType: 'japanese-vocab',
      inputData: {
        targetWord: '食べる',
        romaji: 'taberu',
        meaning: 'to eat',
        hiragana: 'たべる',
        kanji: '食べる',
        voiceoverEnabled: false,
        durationSeconds: 3,
        cues: [
          { text: '一緒にラーメンを食べる', startSeconds: 0.2, endSeconds: 2.4 },
          { text: '空が青い', startSeconds: 2.5, endSeconds: 4 },
        ],
      },
    });
    createdDirs.push(path.join(storageRoot(), project.id));
    mkdirSync(path.join(storageRoot(), project.id, 'uploads'), { recursive: true });
    const clipPath = path.join(storageRoot(), project.id, 'uploads', 'owned.mp4');
    await generateSolidColorClip({
      outputPath: clipPath,
      width: 720,
      height: 720,
      durationSeconds: 5,
      fps: 30,
    });
    const asset = createAsset({
      projectId: project.id,
      filename: 'owned.mp4',
      originalFilename: 'owned.mp4',
      filePath: path.relative(storageRoot(), clipPath).replace(/\\/g, '/'),
      fileType: 'video',
      mimeType: 'video/mp4',
      fileSize: 1000,
      metadata: {
        role: 'source_video',
        assetRole: 'source_video',
        durationSeconds: 5,
        width: 720,
        height: 720,
        isMockFixture: false,
      },
    });

    const ctx = contextFor(project, job);
    ctx.inputData.sourceVideoAssetIds = [asset.id];
    const validated = await japaneseVocabValidateInputStep.execute(ctx);
    const afterIngest = await ingestUploadedClipsStep.execute({
      ...ctx,
      previousOutputs: { validate_input: validated.output },
    });
    const afterIndex = await buildSubtitleIndexStep.execute({
      ...ctx,
      previousOutputs: {
        validate_input: validated.output,
        ingest_uploaded_clips: afterIngest.output,
      },
    });
    assert.equal((afterIndex.output.segmentCount as number) > 0, true);
    assert.equal(listSubtitleSegmentsByJob(job.id).length, 2);

    const afterRank = await rankCandidatesStep.execute({
      ...ctx,
      previousOutputs: {
        validate_input: validated.output,
        ingest_uploaded_clips: afterIngest.output,
        build_subtitle_index: afterIndex.output,
      },
    });
    const afterGuard = await guardrailCheckStep.execute({
      ...ctx,
      previousOutputs: {
        rank_candidates: afterRank.output,
      },
    });
    const accepted = afterGuard.output.accepted as unknown[];
    assert.equal(accepted.length, 1);

    const mismatchJob = createJob({
      projectId: project.id,
      title: 'mismatch',
      topic: '走る',
      pipelineType: 'japanese-vocab',
      inputData: {
        targetWord: '走る',
        romaji: 'hashiru',
        meaning: 'to run',
        cues: [{ text: '空が青い', startSeconds: 0, endSeconds: 1.5, assetId: asset.id }],
        sourceVideoAssetIds: [asset.id],
      },
    });
    const mismatchCtx = contextFor(project, mismatchJob);
    await ingestUploadedClipsStep.execute(mismatchCtx);
    await buildSubtitleIndexStep.execute({
      ...mismatchCtx,
      previousOutputs: {
        ingest_uploaded_clips: { clips: [{ assetId: asset.id }] },
      },
    });
    const mismatchRank = await rankCandidatesStep.execute(mismatchCtx);
    await assert.rejects(
      async () =>
        guardrailCheckStep.execute({
          ...mismatchCtx,
          previousOutputs: { rank_candidates: mismatchRank.output },
        }),
      /Guardrail rejected all clips/,
    );
    assert.ok(
      getLogsByJob(mismatchJob.id).some((log) => log.message === 'clip_rejected_guardrail'),
    );

    const rendered = await renderBundaiTemplateStep.execute({
      ...ctx,
      previousOutputs: {
        guardrail_check: afterGuard.output,
      },
    });
    assert.equal(rendered.output.videoCount, 1);
  });
});
