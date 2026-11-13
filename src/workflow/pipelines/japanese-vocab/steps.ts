import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { AppError } from '../../../core/errors/AppError.js';
import { getAssetById, getAssetsByProject } from '../../../database/repositories/asset.repository.js';
import {
  createSubtitleSegment,
  deleteSubtitleSegmentsByJob,
  listSubtitleSegmentsByJob,
} from '../../../database/repositories/subtitle-segment.repository.js';
import { createLog } from '../../../database/repositories/workflow-log.repository.js';
import { parseJson } from '../../../utils/json.js';
import { assetService } from '../../../modules/assets/asset.service.js';
import { reviewService } from '../../../modules/reviews/review.service.js';
import { storageRoot } from '../../../storage/paths.js';
import { toStorageRelativePath } from '../../../media/ffmpeg/index.js';
import { createMockStep } from '../../steps/base-step.js';
import type { WorkflowStepDefinition } from '../../types/workflow.types.js';
import { renderBundaiClip, BUNDAI_TEMPLATE } from './bundai-renderer.js';
import { applyVocabGuardrail } from './guardrail.js';
import { rerankWithLlm, selectTopCandidates } from './ranking.js';
import { parseJobCues, parseSrt } from './subtitle-cues.js';
import { parseVocabCard } from './vocab.js';

function absAssetPath(filePath: string): string {
  return path.isAbsolute(filePath) ? filePath : path.join(storageRoot(), filePath);
}

function isSourceVideo(metadata: Record<string, unknown>): boolean {
  return metadata.role === 'source_video' || metadata.assetRole === 'source_video';
}

export const japaneseVocabValidateInputStep: WorkflowStepDefinition = createMockStep(
  'validate_input',
  (context) => {
    const topic =
      (typeof context.inputData.topic === 'string' && context.inputData.topic.trim()) ||
      context.job.topic.trim();
    if (!topic) {
      throw new AppError(400, 'Target word / topic is required', { code: 'INVALID_JOB_INPUT' });
    }
    const card = parseVocabCard(context.inputData, topic);
    const sourceVideoAssetIds = Array.isArray(context.inputData.sourceVideoAssetIds)
      ? context.inputData.sourceVideoAssetIds.filter((id): id is string => typeof id === 'string')
      : [];
    return {
      topic: card.targetWord,
      pipelineType: 'japanese-vocab',
      validated: true,
      vocab: card,
      sourceVideoAssetIds,
      voiceoverEnabled: context.inputData.voiceoverEnabled === true,
      backgroundMusicEnabled: context.inputData.backgroundMusicEnabled === true,
      subtitlesEnabled: context.inputData.subtitlesEnabled === true,
    };
  },
);

export const ingestUploadedClipsStep: WorkflowStepDefinition = {
  name: 'ingest_uploaded_clips',
  execute(context) {
    const requested = Array.isArray(context.inputData.sourceVideoAssetIds)
      ? new Set(
          context.inputData.sourceVideoAssetIds.filter((id): id is string => typeof id === 'string'),
        )
      : null;

    const clips = [];
    for (const asset of getAssetsByProject(context.project.id)) {
      if (asset.file_type !== 'video') continue;
      const metadata = asset.metadata
        ? parseJson<Record<string, unknown>>(asset.metadata, {})
        : {};
      if (!isSourceVideo(metadata)) continue;
      if (requested && requested.size > 0 && !requested.has(asset.id)) continue;
      if (metadata.isMockFixture === true) {
        throw new AppError(400, 'Mock fixture videos cannot be ingested', {
          code: 'MOCK_FIXTURE_REJECTED',
          details: { assetId: asset.id },
        });
      }
      clips.push({
        assetId: asset.id,
        filePath: asset.file_path,
        durationSeconds:
          typeof metadata.durationSeconds === 'number' ? metadata.durationSeconds : null,
        width: typeof metadata.width === 'number' ? metadata.width : null,
        height: typeof metadata.height === 'number' ? metadata.height : null,
      });
    }

    if (clips.length === 0) {
      throw new AppError(400, 'Upload at least one source video for japanese-vocab', {
        code: 'NO_SOURCE_VIDEOS',
      });
    }

    createLog({
      jobId: context.job.id,
      stepName: 'ingest_uploaded_clips',
      level: 'info',
      message: 'ingested_uploaded_clips',
      metadata: { count: clips.length },
    });

    return { output: { clips } };
  },
};

export const buildSubtitleIndexStep: WorkflowStepDefinition = {
  name: 'build_subtitle_index',
  async execute(context) {
    deleteSubtitleSegmentsByJob(context.job.id);
    const ingest = context.previousOutputs.ingest_uploaded_clips;
    const clips = Array.isArray(ingest?.clips) ? ingest.clips : [];
    const jobCues = parseJobCues(context.inputData);

    let created = 0;
    for (const clip of clips) {
      if (!clip || typeof clip !== 'object') continue;
      const assetId = (clip as { assetId?: string }).assetId;
      if (!assetId) continue;
      const asset = getAssetById(assetId);
      if (!asset || asset.project_id !== context.project.id) {
        throw new AppError(400, 'Source video does not belong to this project', {
          code: 'ASSET_OWNERSHIP_INVALID',
          details: { assetId },
        });
      }

      const cuesForClip = jobCues.filter((cue) => !cue.assetId || cue.assetId === assetId);
      let cues = cuesForClip;
      if (cues.length === 0) {
        const subtitleAsset = getAssetsByProject(context.project.id).find((row) => {
          if (row.file_type !== 'subtitle') return false;
          const metadata = row.metadata
            ? parseJson<Record<string, unknown>>(row.metadata, {})
            : {};
          return metadata.sourceVideoAssetId === assetId;
        });
        if (subtitleAsset) {
          const srt = await readFile(absAssetPath(subtitleAsset.file_path), 'utf8');
          cues = parseSrt(srt);
        }
      }

      if (cues.length === 0) {
        throw new AppError(
          400,
          'No owned subtitle cues for uploaded video. Provide job cues or an uploaded SRT. Do not use third-party anime subtitles.',
          { code: 'NO_SUBTITLE_CUES', details: { assetId } },
        );
      }

      for (const cue of cues) {
        createSubtitleSegment({
          projectId: context.project.id,
          assetId,
          jobId: context.job.id,
          text: cue.text,
          startSeconds: cue.startSeconds,
          endSeconds: cue.endSeconds,
          language: 'ja',
          source: jobCues.length > 0 ? 'job_cues' : 'uploaded_srt',
        });
        created += 1;
      }
    }

    createLog({
      jobId: context.job.id,
      stepName: 'build_subtitle_index',
      level: 'info',
      message: 'subtitle_index_built',
      metadata: { segmentCount: created, note: 'user-owned uploads only' },
    });

    return { output: { segmentCount: created } };
  },
};

export const rankCandidatesStep: WorkflowStepDefinition = {
  name: 'rank_candidates',
  async execute(context) {
    const card = parseVocabCard(context.inputData, context.job.topic);
    const segments = listSubtitleSegmentsByJob(context.job.id);
    const top50 = selectTopCandidates(segments, card, 50);
    const top5 = await rerankWithLlm(top50, card);
    createLog({
      jobId: context.job.id,
      stepName: 'rank_candidates',
      level: 'info',
      message: 'candidates_ranked',
      metadata: { considered: top50.length, selected: top5.length },
    });
    return {
      output: {
        considered: top50.length,
        ranked: top5,
      },
    };
  },
};

export const guardrailCheckStep: WorkflowStepDefinition = {
  name: 'guardrail_check',
  execute(context) {
    const card = parseVocabCard(context.inputData, context.job.topic);
    const ranked = (context.previousOutputs.rank_candidates?.ranked ?? []) as Array<{
      segmentId: string;
      assetId: string;
      text: string;
      startSeconds: number;
      endSeconds: number;
      heuristicScore: number;
      llmRank: number | null;
    }>;
    const result = applyVocabGuardrail(ranked, card, BUNDAI_TEMPLATE.maxClips);
    for (const rejected of result.rejected) {
      createLog({
        jobId: context.job.id,
        stepName: 'guardrail_check',
        level: 'warn',
        message: 'clip_rejected_guardrail',
        metadata: {
          segmentId: rejected.candidate.segmentId,
          reason: rejected.reason,
          text: rejected.candidate.text,
        },
      });
    }
    if (result.accepted.length === 0) {
      throw new AppError(400, 'Guardrail rejected all clips: target word form was not spoken', {
        code: 'GUARDRAIL_NO_CLIPS',
      });
    }
    createLog({
      jobId: context.job.id,
      stepName: 'guardrail_check',
      level: 'info',
      message: 'guardrail_accepted_clips',
      metadata: { accepted: result.accepted.length, rejected: result.rejected.length },
    });
    return {
      output: {
        accepted: result.accepted,
        rejectedCount: result.rejected.length,
      },
    };
  },
};

export const renderBundaiTemplateStep: WorkflowStepDefinition = {
  name: 'render_bundai_template',
  async execute(context) {
    const card = parseVocabCard(context.inputData, context.job.topic);
    const accepted = (context.previousOutputs.guardrail_check?.accepted ?? []) as Array<{
      assetId: string;
      text: string;
      startSeconds: number;
      endSeconds: number;
    }>;
    const clips = accepted.slice(0, BUNDAI_TEMPLATE.maxClips);
    const requestedDuration =
      typeof context.inputData.durationSeconds === 'number' &&
      Number.isFinite(context.inputData.durationSeconds)
        ? context.inputData.durationSeconds
        : BUNDAI_TEMPLATE.targetDurationSeconds;
    const targetDuration = Math.max(1.2, Math.min(requestedDuration, BUNDAI_TEMPLATE.targetDurationSeconds));
    const perClip = targetDuration / Math.max(1, clips.length);
    const workDir = path.join(
      storageRoot(),
      context.project.id,
      context.job.id,
      'bundai',
    );

    const rendered = [];
    for (const [index, clip] of clips.entries()) {
      const asset = getAssetById(clip.assetId);
      if (!asset) {
        throw new AppError(404, 'Source clip missing', { code: 'ASSET_NOT_FOUND' });
      }
      const metadata = asset.metadata
        ? parseJson<Record<string, unknown>>(asset.metadata, {})
        : {};
      if (metadata.isMockFixture === true) {
        throw new AppError(400, 'Cannot render mock fixtures into Bundai template', {
          code: 'MOCK_FIXTURE_REJECTED',
        });
      }
      const filename = `bundai-scene-${index + 1}-${uuidv4()}.mp4`;
      const outputPath = path.join(workDir, filename);
      const duration = Math.max(1.2, perClip);
      await renderBundaiClip({
        sourcePath: absAssetPath(asset.file_path),
        outputPath,
        startSeconds: clip.startSeconds,
        durationSeconds: duration,
        card,
        englishSubtitle: card.meaning || clip.text,
        japaneseSentence: clip.text,
      });

      const fileSize = (await stat(outputPath)).size;
      const sceneAsset = assetService.create({
        projectId: context.project.id,
        jobId: context.job.id,
        filename,
        originalFilename: filename,
        filePath: toStorageRelativePath(outputPath),
        fileType: 'video',
        mimeType: 'video/mp4',
        fileSize,
        metadata: {
          assetRole: 'scene_video',
          role: 'scene_video',
          sceneNumber: index + 1,
          durationSeconds: duration,
          width: BUNDAI_TEMPLATE.width,
          height: BUNDAI_TEMPLATE.height,
          fps: BUNDAI_TEMPLATE.fps,
          isMockFixture: false,
          provider: 'ffmpeg',
          model: 'bundai-template',
        },
      });
      rendered.push({ assetId: sceneAsset.id, sceneNumber: index + 1 });
    }

    createLog({
      jobId: context.job.id,
      stepName: 'render_bundai_template',
      level: 'info',
      message: 'bundai_scenes_rendered',
      metadata: { videoCount: rendered.length },
    });

    return { output: { videoCount: rendered.length, scenes: rendered } };
  },
};

export const japaneseVocabReviewStep: WorkflowStepDefinition = {
  name: 'review',
  execute(context) {
    const compose = context.previousOutputs.compose ?? {};
    const rendered = compose.renderedVideo as { assetId?: string } | undefined;
    if (!rendered?.assetId) {
      throw new AppError(400, 'Rendered video is required before review', {
        code: 'MISSING_RENDERED_VIDEO',
      });
    }
    const reviewResult = reviewService.tryEnsureReviewForRenderedAsset({
      projectId: context.project.id,
      jobId: context.job.id,
      renderedAssetId: rendered.assetId,
      stepName: 'review',
    });
    return {
      output: {
        contentReview: reviewResult.ok
          ? { reviewId: reviewResult.reviewId, ensured: true }
          : { ensured: false, error: reviewResult.error, code: reviewResult.code },
      },
    };
  },
};
