import path from 'node:path';
import { env } from '../../config/env.js';
import { getAssetsByJob } from '../../database/repositories/asset.repository.js';
import { getJobById } from '../../database/repositories/job.repository.js';
import { createLog } from '../../database/repositories/workflow-log.repository.js';
import {
  CompositionError,
  buildUniqueRenderedFilename,
  ensureCompositionWorkDir,
  ensureRenderedAssetsDir,
  resolveCompositionConfigFromEnv,
  resolveRenderedWritePath,
  toStorageRelativePath,
  videoCompositionService,
  type CompositionConfigInput,
  type SubtitleFormat,
  type VoiceoverSegmentRef,
} from '../../media/composition/index.js';
import { detectFfmpegAvailability } from '../../media/ffmpeg/index.js';
import { assetService } from '../../modules/assets/asset.service.js';
import { reviewService } from '../../modules/reviews/review.service.js';
import { storageRoot } from '../../storage/paths.js';
import { parseJson } from '../../utils/json.js';
import type { WorkflowContext, WorkflowStepDefinition } from '../types/workflow.types.js';

function assertNotCancelled(context: WorkflowContext, stepName: string): void {
  const latest = getJobById(context.job.id);
  if (latest?.status === 'cancelled' || context.cancellationRequested) {
    createLog({
      jobId: context.job.id,
      stepName,
      level: 'warn',
      message: 'final_render_cancelled',
      metadata: { reason: 'job_cancelled' },
    });
    throw new CompositionError('CANCELLED', 'Job cancelled during final composition', {
      retryable: false,
    });
  }
}

function absPath(filePath: string): string {
  return path.isAbsolute(filePath) ? filePath : path.join(storageRoot(), filePath);
}

function findExistingRenderedAsset(jobId: string) {
  for (const asset of getAssetsByJob(jobId)) {
    if (asset.file_type !== 'video') continue;
    const metadata = asset.metadata
      ? parseJson<Record<string, unknown>>(asset.metadata, {})
      : {};
    if (metadata.assetRole === 'rendered_video' || metadata.asset_role === 'rendered_video') {
      return {
        assetId: asset.id,
        filename: asset.filename,
        filePath: asset.file_path,
        reused: true as const,
        provider: typeof metadata.provider === 'string' ? metadata.provider : 'ffmpeg',
        model: typeof metadata.model === 'string' ? metadata.model : 'local-ffmpeg',
        width: typeof metadata.width === 'number' ? metadata.width : null,
        height: typeof metadata.height === 'number' ? metadata.height : null,
        durationSeconds:
          typeof metadata.durationSeconds === 'number'
            ? metadata.durationSeconds
            : typeof metadata.duration_seconds === 'number'
              ? metadata.duration_seconds
              : null,
        sourceFinalVideoAssetId:
          typeof metadata.sourceFinalVideoAssetId === 'string'
            ? metadata.sourceFinalVideoAssetId
            : null,
        sourceVoiceoverAssetIds: Array.isArray(metadata.sourceVoiceoverAssetIds)
          ? metadata.sourceVoiceoverAssetIds
          : [],
        sourceMusicAssetId:
          typeof metadata.sourceMusicAssetId === 'string' ? metadata.sourceMusicAssetId : null,
        sourceSubtitleAssetId:
          typeof metadata.sourceSubtitleAssetId === 'string'
            ? metadata.sourceSubtitleAssetId
            : null,
        isMockFixture: metadata.isMockFixture === true,
      };
    }
  }
  return null;
}

function findFinalVideoAsset(jobId: string, projectId: string) {
  for (const asset of getAssetsByJob(jobId)) {
    if (asset.file_type !== 'video') continue;
    if (asset.project_id !== projectId || asset.job_id !== jobId) {
      throw new CompositionError('INVALID_INPUT', 'Video asset ownership mismatch', {
        retryable: false,
        details: { assetId: asset.id },
      });
    }
    const metadata = asset.metadata
      ? parseJson<Record<string, unknown>>(asset.metadata, {})
      : {};
    if (metadata.assetRole === 'final_video' || metadata.asset_role === 'final_video') {
      return {
        assetId: asset.id,
        absolutePath: absPath(asset.file_path),
      };
    }
  }
  return null;
}

function collectVoiceoverSegments(jobId: string, projectId: string): VoiceoverSegmentRef[] {
  const segments: VoiceoverSegmentRef[] = [];
  for (const asset of getAssetsByJob(jobId)) {
    if (asset.file_type !== 'audio') continue;
    if (asset.project_id !== projectId || asset.job_id !== jobId) {
      throw new CompositionError('INVALID_INPUT', 'Audio asset ownership mismatch', {
        retryable: false,
        details: { assetId: asset.id },
      });
    }
    const metadata = asset.metadata
      ? parseJson<Record<string, unknown>>(asset.metadata, {})
      : {};
    if (metadata.assetRole !== 'voiceover') continue;
    const sceneNumber =
      typeof metadata.sceneNumber === 'number'
        ? metadata.sceneNumber
        : typeof metadata.scene_number === 'number'
          ? metadata.scene_number
          : null;
    if (sceneNumber == null) continue;
    const segmentIndex =
      typeof metadata.segmentIndex === 'number'
        ? metadata.segmentIndex
        : typeof metadata.segment_index === 'number'
          ? metadata.segment_index
          : 0;
    segments.push({
      assetId: asset.id,
      absolutePath: absPath(asset.file_path),
      sceneNumber,
      segmentIndex,
    });
  }
  return segments;
}

function findMusicAsset(jobId: string, projectId: string) {
  for (const asset of getAssetsByJob(jobId)) {
    if (asset.file_type !== 'audio') continue;
    if (asset.project_id !== projectId || asset.job_id !== jobId) continue;
    const metadata = asset.metadata
      ? parseJson<Record<string, unknown>>(asset.metadata, {})
      : {};
    if (metadata.assetRole === 'background_music' || metadata.asset_role === 'background_music') {
      return {
        assetId: asset.id,
        absolutePath: absPath(asset.file_path),
      };
    }
  }
  return null;
}

function findSubtitleAsset(jobId: string, projectId: string) {
  for (const asset of getAssetsByJob(jobId)) {
    if (asset.project_id !== projectId || asset.job_id !== jobId) continue;
    const metadata = asset.metadata
      ? parseJson<Record<string, unknown>>(asset.metadata, {})
      : {};
    if (metadata.assetRole !== 'subtitles' && metadata.asset_role !== 'subtitles') continue;
    const formatRaw =
      typeof metadata.format === 'string'
        ? metadata.format
        : path.extname(asset.filename).replace('.', '');
    const format: SubtitleFormat = formatRaw === 'vtt' ? 'vtt' : 'srt';
    return {
      assetId: asset.id,
      absolutePath: absPath(asset.file_path),
      format,
    };
  }
  return null;
}

function resolveFlags(context: WorkflowContext): {
  voiceoverEnabled: boolean;
  backgroundMusicEnabled: boolean;
  subtitlesEnabled: boolean;
  subtitleMode: 'burn' | 'embed' | 'omit';
  configOverrides: CompositionConfigInput;
} {
  const settings = parseJson<Record<string, unknown>>(context.project.settings, {});
  const input = context.inputData;

  const silentAsmr = input.silentAsmr === true || settings.silentAsmr === true;
  const bundaiDefaults = context.job.pipeline_type === 'japanese-vocab';
  const voiceoverEnabled = bundaiDefaults
    ? input.voiceoverEnabled === true && !silentAsmr
    : !silentAsmr &&
      input.voiceoverEnabled !== false &&
      settings.voiceoverEnabled !== false;

  const musicAsset = findMusicAsset(context.job.id, context.project.id);
  const backgroundMusicEnabled =
    Boolean(musicAsset) &&
    input.backgroundMusicEnabled !== false &&
    settings.backgroundMusicEnabled !== false;

  const subtitleAsset = findSubtitleAsset(context.job.id, context.project.id);
  const subtitlesExplicitOff =
    input.subtitlesEnabled === false || settings.subtitlesEnabled === false;
  const subtitlesEnabled = Boolean(subtitleAsset) && !subtitlesExplicitOff;

  const modeRaw =
    (typeof input.subtitleMode === 'string' && input.subtitleMode) ||
    (typeof settings.subtitleMode === 'string' && settings.subtitleMode) ||
    env.COMPOSITION_SUBTITLE_MODE;
  const subtitleMode =
    modeRaw === 'embed' || modeRaw === 'omit' || modeRaw === 'burn' ? modeRaw : 'burn';

  const configOverrides: CompositionConfigInput = {
    voiceoverEnabled,
    backgroundMusicEnabled,
    subtitlesEnabled,
    subtitleMode: subtitlesEnabled ? subtitleMode : 'omit',
  };

  if (typeof input.voiceoverVolume === 'number') {
    configOverrides.voiceoverVolume = input.voiceoverVolume;
  }
  if (typeof input.backgroundMusicVolume === 'number') {
    configOverrides.backgroundMusicVolume = input.backgroundMusicVolume;
  }
  if (typeof input.audioDuckingEnabled === 'boolean') {
    configOverrides.audioDuckingEnabled = input.audioDuckingEnabled;
  }
  if (typeof input.outputQuality === 'string') {
    if (input.outputQuality === 'draft' || input.outputQuality === 'standard' || input.outputQuality === 'high') {
      configOverrides.outputQuality = input.outputQuality;
    }
  }

  return {
    voiceoverEnabled,
    backgroundMusicEnabled,
    subtitlesEnabled,
    subtitleMode: configOverrides.subtitleMode ?? 'omit',
    configOverrides,
  };
}

export function createCompositionStep(stepName: string): WorkflowStepDefinition {
  return {
    name: stepName,
    async execute(context) {
      assertNotCancelled(context, stepName);

      const existing = findExistingRenderedAsset(context.job.id);
      if (existing) {
        createLog({
          jobId: context.job.id,
          stepName,
          level: 'info',
          message: 'final_render_reused',
          metadata: { assetId: existing.assetId },
        });
        // Idempotent review repair on resume — does not re-render.
        const reviewResult = reviewService.tryEnsureReviewForRenderedAsset({
          projectId: context.project.id,
          jobId: context.job.id,
          renderedAssetId: existing.assetId,
          stepName,
        });
        return {
          output: {
            renderedVideo: existing,
            contentReview: reviewResult.ok
              ? { reviewId: reviewResult.reviewId, ensured: true }
              : { ensured: false, error: reviewResult.error, code: reviewResult.code },
            _composition: {
              provider: 'ffmpeg',
              model: 'local-ffmpeg',
              reused: true,
              finishedAt: new Date().toISOString(),
            },
          },
        };
      }

      const availability = await detectFfmpegAvailability();
      if (!availability.ready) {
        throw new CompositionError(
          'NOT_AVAILABLE',
          'FFmpeg/FFprobe are required for final composition',
          { retryable: false },
        );
      }

      const finalVideo = findFinalVideoAsset(context.job.id, context.project.id);
      if (!finalVideo) {
        throw new CompositionError(
          'MISSING_SOURCE',
          'Final assembled video asset is required before composition',
          { retryable: false },
        );
      }

      const flags = resolveFlags(context);
      const voiceoverSegments = flags.voiceoverEnabled
        ? collectVoiceoverSegments(context.job.id, context.project.id)
        : [];
      const music = flags.backgroundMusicEnabled
        ? findMusicAsset(context.job.id, context.project.id)
        : null;
      const subtitles = flags.subtitlesEnabled
        ? findSubtitleAsset(context.job.id, context.project.id)
        : null;

      const config = resolveCompositionConfigFromEnv(flags.configOverrides);

      const controller = new AbortController();
      const cancelWatcher = setInterval(() => {
        const latest = getJobById(context.job.id);
        if (latest?.status === 'cancelled') {
          controller.abort();
        }
      }, 500);

      let workDir: string | null = null;
      try {
        await ensureRenderedAssetsDir(context.project.id, context.job.id);
        workDir = await ensureCompositionWorkDir(context.project.id, context.job.id);
        const filename = buildUniqueRenderedFilename();
        const outputPath = resolveRenderedWritePath(
          context.project.id,
          context.job.id,
          filename,
        );

        createLog({
          jobId: context.job.id,
          stepName,
          level: 'info',
          message: 'final_render_started',
          metadata: {
            voiceoverEnabled: config.voiceoverEnabled,
            backgroundMusicEnabled: config.backgroundMusicEnabled,
            subtitlesEnabled: config.subtitlesEnabled,
            subtitleMode: config.subtitleMode,
            voiceoverSegmentCount: voiceoverSegments.length,
          },
        });

        const result = await videoCompositionService.compose({
          projectId: context.project.id,
          jobId: context.job.id,
          config,
          sources: {
            finalVideo,
            voiceoverSegments,
            music,
            subtitles,
          },
          workDir,
          outputPath,
          signal: controller.signal,
        });

        assertNotCancelled(context, stepName);

        const asset = assetService.create({
          projectId: context.project.id,
          jobId: context.job.id,
          filename,
          originalFilename: filename,
          filePath: toStorageRelativePath(result.outputPath),
          fileType: 'video',
          mimeType: 'video/mp4',
          fileSize: result.fileSize,
          metadata: {
            provider: 'ffmpeg',
            model: 'local-ffmpeg',
            assetRole: 'rendered_video',
            file_type: 'video',
            sourceFinalVideoAssetId: result.sourceFinalVideoAssetId,
            sourceVoiceoverAssetIds: result.sourceVoiceoverAssetIds,
            sourceMusicAssetId: result.sourceMusicAssetId,
            sourceSubtitleAssetId: result.sourceSubtitleAssetId,
            voiceoverEnabled: result.voiceoverEnabled,
            musicEnabled: result.musicEnabled,
            subtitlesEnabled: result.subtitlesEnabled,
            subtitleMode: result.subtitleMode,
            audioCodec: result.audioCodec,
            videoCodec: result.videoCodec,
            width: result.width,
            height: result.height,
            fps: result.fps,
            durationSeconds: result.durationSeconds,
            format: 'mp4',
            fileSize: result.fileSize,
            renderTimestamp: result.renderTimestamp,
            hasAudio: result.hasAudio,
            hasSubtitleStream: result.hasSubtitleStream,
            isMockFixture: false,
            validationStatus: 'valid',
          },
        });

        createLog({
          jobId: context.job.id,
          stepName,
          level: 'info',
          message: 'final_render_saved',
          metadata: {
            assetId: asset.id,
            durationSeconds: result.durationSeconds,
            fileSize: result.fileSize,
            hasAudio: result.hasAudio,
            subtitleMode: result.subtitleMode,
          },
        });

        // Editorial review is separate from job execution success.
        const reviewResult = reviewService.tryEnsureReviewForRenderedAsset({
          projectId: context.project.id,
          jobId: context.job.id,
          renderedAssetId: asset.id,
          stepName,
        });

        return {
          output: {
            renderedVideo: {
              assetId: asset.id,
              filename: asset.filename,
              filePath: asset.filePath,
              reused: false,
              provider: 'ffmpeg',
              model: 'local-ffmpeg',
              width: result.width,
              height: result.height,
              durationSeconds: result.durationSeconds,
              sourceFinalVideoAssetId: result.sourceFinalVideoAssetId,
              sourceVoiceoverAssetIds: result.sourceVoiceoverAssetIds,
              sourceMusicAssetId: result.sourceMusicAssetId,
              sourceSubtitleAssetId: result.sourceSubtitleAssetId,
              isMockFixture: false,
            },
            contentReview: reviewResult.ok
              ? { reviewId: reviewResult.reviewId, ensured: true }
              : { ensured: false, error: reviewResult.error, code: reviewResult.code },
            _composition: {
              provider: 'ffmpeg',
              model: 'local-ffmpeg',
              finishedAt: new Date().toISOString(),
              validationStatus: 'valid',
            },
          },
        };
      } catch (error) {
        createLog({
          jobId: context.job.id,
          stepName,
          level: 'error',
          message: 'final_render_failed',
          metadata: {
            code: error instanceof CompositionError ? error.code : 'UNKNOWN',
            error: error instanceof Error ? error.message : String(error),
          },
        });
        throw error;
      } finally {
        clearInterval(cancelWatcher);
      }
    },
  };
}

export const generalFinalRenderStep = createCompositionStep('render_final_video');
export const dentalFinalRenderStep = createCompositionStep('render_final_dental_video');
