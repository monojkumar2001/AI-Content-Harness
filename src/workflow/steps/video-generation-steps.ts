import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { env } from '../../config/env.js';
import { getAssetsByJob } from '../../database/repositories/asset.repository.js';
import { getJobById } from '../../database/repositories/job.repository.js';
import { createLog } from '../../database/repositories/workflow-log.repository.js';
import { assetService } from '../../modules/assets/asset.service.js';
import { dentalAsmrVideoPrompt } from '../../prompts/dental-asmr/video.prompt.js';
import { generalVideoPrompt } from '../../prompts/general/video.prompt.js';
import { VideoProviderError } from '../../providers/video/errors/video-provider.error.js';
import { videoProviderService } from '../../providers/video/services/video-provider.service.js';
import {
  buildUniqueVideoFilename,
  writeVideoAssetFile,
} from '../../providers/video/storage/video-storage.js';
import type { VideoAspectRatio } from '../../providers/video/types/video.types.js';
import { validateVideoBytes } from '../../providers/video/validation/video-file.js';
import { storageRoot } from '../../storage/paths.js';
import { parseJson } from '../../utils/json.js';
import type { WorkflowContext, WorkflowStepDefinition } from '../types/workflow.types.js';

interface SceneLike {
  scene_number: number;
  visual_description: string;
  on_screen_text?: string;
  narration?: string;
  duration_seconds?: number;
}

function readScenes(context: WorkflowContext, sceneStepNames: string[]): SceneLike[] {
  for (const name of sceneStepNames) {
    const output = context.previousOutputs[name];
    if (!output) continue;
    const scenes = output.scenes;
    if (Array.isArray(scenes) && scenes.length > 0) {
      return scenes as SceneLike[];
    }
  }
  throw new Error('Scene plan output missing; cannot generate scene videos');
}

function resolveAspectRatio(context: WorkflowContext): VideoAspectRatio {
  const settings = parseJson<Record<string, unknown>>(context.project.settings, {});
  const fromSettings = settings.aspectRatio ?? settings.aspect_ratio;
  if (fromSettings === '9:16' || fromSettings === '16:9' || fromSettings === '1:1') {
    return fromSettings;
  }
  return env.VIDEO_DEFAULT_ASPECT_RATIO;
}

function findExistingSceneVideo(jobId: string, sceneNumber: number) {
  const assets = getAssetsByJob(jobId);
  for (const asset of assets) {
    if (asset.file_type !== 'video') continue;
    const metadata = asset.metadata
      ? parseJson<Record<string, unknown>>(asset.metadata, {})
      : {};
    if (metadata.sceneNumber === sceneNumber || metadata.scene_number === sceneNumber) {
      return {
        assetId: asset.id,
        filename: asset.filename,
        filePath: asset.file_path,
        sceneNumber,
        sourceImageAssetId:
          typeof metadata.sourceImageAssetId === 'string'
            ? metadata.sourceImageAssetId
            : typeof metadata.source_image_asset_id === 'string'
              ? metadata.source_image_asset_id
              : null,
        reused: true as const,
        provider: typeof metadata.provider === 'string' ? metadata.provider : null,
        model: typeof metadata.model === 'string' ? metadata.model : null,
        width: typeof metadata.width === 'number' ? metadata.width : null,
        height: typeof metadata.height === 'number' ? metadata.height : null,
        format: typeof metadata.format === 'string' ? metadata.format : null,
        fileSize: asset.file_size,
        durationSeconds:
          typeof metadata.durationSeconds === 'number'
            ? metadata.durationSeconds
            : typeof metadata.duration_seconds === 'number'
              ? metadata.duration_seconds
              : null,
        prompt: typeof metadata.prompt === 'string' ? metadata.prompt : null,
        isMockFixture: metadata.isMockFixture === true || metadata.mockFixture === true,
      };
    }
  }
  return null;
}

function findSceneImageAsset(jobId: string, sceneNumber: number) {
  const assets = getAssetsByJob(jobId);
  for (const asset of assets) {
    if (asset.file_type !== 'image') continue;
    const metadata = asset.metadata
      ? parseJson<Record<string, unknown>>(asset.metadata, {})
      : {};
    if (metadata.sceneNumber === sceneNumber || metadata.scene_number === sceneNumber) {
      return asset;
    }
  }
  return null;
}

async function loadSourceImageBytes(filePath: string): Promise<Buffer> {
  const absolute = path.isAbsolute(filePath)
    ? filePath
    : path.join(storageRoot(), filePath);
  return readFile(absolute);
}

function assertNotCancelled(context: WorkflowContext, stepName: string): void {
  const latest = getJobById(context.job.id);
  if (latest?.status === 'cancelled' || context.cancellationRequested) {
    createLog({
      jobId: context.job.id,
      stepName,
      level: 'warn',
      message: 'scene_video_cancelled',
      metadata: { reason: 'job_cancelled' },
    });
    throw new VideoProviderError('CANCELLED', 'Job cancelled during scene video generation', {
      retryable: false,
    });
  }
}

function createSceneVideoStep(
  stepName: string,
  options: {
    sceneStepNames: string[];
    imageStepNames: string[];
    promptBuilder: typeof generalVideoPrompt;
  },
): WorkflowStepDefinition {
  return {
    name: stepName,
    async execute(context) {
      const scenes = readScenes(context, options.sceneStepNames);
      const settings = parseJson<Record<string, unknown>>(context.project.settings, {});
      const aspectRatio = resolveAspectRatio(context);
      const topic =
        (context.previousOutputs.validate_input?.topic as string | undefined) ??
        (context.previousOutputs.prepare_topic?.topic as string | undefined) ??
        (context.previousOutputs.prepare_dental_topic?.topic as string | undefined) ??
        context.job.topic;
      const tone =
        typeof settings.tone === 'string'
          ? settings.tone
          : (context.previousOutputs.prepare_dental_topic?.tone as string | undefined) ??
            (context.previousOutputs.prepare_topic?.angle as string | undefined);
      const language = typeof settings.language === 'string' ? settings.language : 'en';

      const generated: Array<Record<string, unknown>> = [];
      const previousMotionHints: string[] = [];

      for (const scene of scenes) {
        assertNotCancelled(context, stepName);

        const existing = findExistingSceneVideo(context.job.id, scene.scene_number);
        if (existing) {
          generated.push(existing);
          if (scene.visual_description) {
            previousMotionHints.push(scene.visual_description);
          }
          createLog({
            jobId: context.job.id,
            stepName,
            level: 'info',
            message: 'scene_video_reused',
            metadata: { sceneNumber: scene.scene_number, assetId: existing.assetId },
          });
          continue;
        }

        let resolvedImage = findSceneImageAsset(context.job.id, scene.scene_number);
        if (!resolvedImage) {
          for (const imageStepName of options.imageStepNames) {
            const images = context.previousOutputs[imageStepName]?.images;
            if (!Array.isArray(images)) continue;
            const match = images.find(
              (item) =>
                typeof item === 'object' &&
                item !== null &&
                (item as { sceneNumber?: number }).sceneNumber === scene.scene_number,
            ) as { assetId?: string } | undefined;
            if (match?.assetId) {
              resolvedImage =
                getAssetsByJob(context.job.id).find((asset) => asset.id === match.assetId) ??
                null;
              if (resolvedImage) break;
            }
          }
        }
        if (!resolvedImage) {
          throw new VideoProviderError(
            'INVALID_SOURCE_IMAGE',
            `Missing source image asset for scene ${scene.scene_number}`,
            { retryable: false },
          );
        }

        const durationSeconds =
          typeof scene.duration_seconds === 'number' && scene.duration_seconds > 0
            ? Math.min(30, Math.max(1, Math.round(scene.duration_seconds)))
            : env.VIDEO_DEFAULT_DURATION_SECONDS;

        const built = options.promptBuilder({
          topic,
          targetPlatform: context.project.platform,
          language,
          ...(tone ? { tone } : {}),
          aspectRatio,
          durationSeconds,
          sceneNumber: scene.scene_number,
          visualDescription: scene.visual_description,
          ...(scene.on_screen_text ? { onScreenText: scene.on_screen_text } : {}),
          ...(scene.narration ? { narration: scene.narration } : {}),
          previousMotionHints: [...previousMotionHints],
        });

        const imageMeta = resolvedImage.metadata
          ? parseJson<Record<string, unknown>>(resolvedImage.metadata, {})
          : {};
        const imageBytes = await loadSourceImageBytes(resolvedImage.file_path);
        const requestId = `${context.job.id}:${stepName}:scene:${scene.scene_number}`;
        const mimeType =
          resolvedImage.mime_type === 'image/jpeg' || resolvedImage.mime_type === 'image/webp'
            ? resolvedImage.mime_type
            : 'image/png';

        let videoResult;
        try {
          videoResult = await videoProviderService.generateVideo({
            prompt: built.prompt,
            negativePrompt: built.negativePrompt,
            sourceImage: {
              bytes: imageBytes,
              mimeType,
              assetId: resolvedImage.id,
              ...(typeof imageMeta.width === 'number' ? { width: imageMeta.width } : {}),
              ...(typeof imageMeta.height === 'number' ? { height: imageMeta.height } : {}),
            },
            durationSeconds,
            aspectRatio,
            ...(env.VIDEO_DEFAULT_RESOLUTION
              ? { resolution: env.VIDEO_DEFAULT_RESOLUTION }
              : {}),
            outputFormat: 'mp4',
            requestId,
            timeoutMs: env.VIDEO_TIMEOUT_MS,
            pollIntervalMs: env.VIDEO_POLL_INTERVAL_MS,
            metadata: {
              jobId: context.job.id,
              projectId: context.project.id,
              sceneNumber: scene.scene_number,
              sourceImageAssetId: resolvedImage.id,
              characterLocked: imageMeta.characterLocked === true,
            },
          });
        } catch (error) {
          createLog({
            jobId: context.job.id,
            stepName,
            level: 'error',
            message: 'scene_video_failed',
            metadata: {
              sceneNumber: scene.scene_number,
              sourceImageAssetId: resolvedImage.id,
              code: error instanceof VideoProviderError ? error.code : 'UNKNOWN',
              error: error instanceof Error ? error.message : String(error),
            },
          });
          throw error;
        }

        const validated = validateVideoBytes(videoResult.bytes, {
          maxBytes: env.VIDEO_MAX_FILE_BYTES,
        });
        const filename = buildUniqueVideoFilename(scene.scene_number, validated.format);
        const written = await writeVideoAssetFile({
          projectId: context.project.id,
          jobId: context.job.id,
          filename,
          bytes: videoResult.bytes,
        });

        const asset = assetService.create({
          projectId: context.project.id,
          jobId: context.job.id,
          filename: written.filename,
          originalFilename: written.filename,
          filePath: written.relativePath,
          fileType: 'video',
          mimeType: validated.mimeType,
          fileSize: validated.fileSize,
          metadata: {
            provider: videoResult.provider,
            model: videoResult.model,
            prompt: built.prompt,
            negativePrompt: built.negativePrompt,
            sceneNumber: scene.scene_number,
            sourceImageAssetId: resolvedImage.id,
            durationSeconds: videoResult.durationSeconds,
            width: videoResult.width,
            height: videoResult.height,
            aspectRatio,
            resolution: videoResult.resolution,
            format: validated.format,
            generationTimestamp: videoResult.finishedAt,
            generationDurationMs: videoResult.durationMs,
            providerOperationId: videoResult.operationId,
            generationStatus: videoResult.generationStatus,
            usage: videoResult.usage,
            validationStatus: 'valid',
            isMockFixture: videoResult.isMockFixture,
          },
        });

        generated.push({
          assetId: asset.id,
          filename: asset.filename,
          filePath: asset.filePath,
          sceneNumber: scene.scene_number,
          sourceImageAssetId: resolvedImage.id,
          reused: false,
          provider: videoResult.provider,
          model: videoResult.model,
          width: videoResult.width,
          height: videoResult.height,
          format: validated.format,
          fileSize: validated.fileSize,
          durationSeconds: videoResult.durationSeconds,
          prompt: built.prompt,
          operationId: videoResult.operationId,
          isMockFixture: videoResult.isMockFixture,
          usage: videoResult.usage,
        });

        previousMotionHints.push(scene.visual_description);

        createLog({
          jobId: context.job.id,
          stepName,
          level: 'info',
          message: 'scene_video_saved',
          metadata: {
            sceneNumber: scene.scene_number,
            assetId: asset.id,
            sourceImageAssetId: resolvedImage.id,
            provider: videoResult.provider,
            model: videoResult.model,
            fileSize: validated.fileSize,
            isMockFixture: videoResult.isMockFixture,
          },
        });
      }

      if (generated.length !== scenes.length) {
        throw new Error(
          `Video step incomplete: expected ${scenes.length} videos, got ${generated.length}`,
        );
      }

      const provider = videoProviderService.getProvider();
      return {
        output: {
          videoCount: generated.length,
          videos: generated,
          _video: {
            provider: provider.id,
            model: provider.model,
            aspectRatio,
            finishedAt: new Date().toISOString(),
            validationStatus: 'valid',
          },
        },
      };
    },
  };
}

export const generalSceneVideosStep = createSceneVideoStep('generate_scene_videos', {
  sceneStepNames: ['generate_scene_plan_mock'],
  imageStepNames: ['generate_scene_images'],
  promptBuilder: generalVideoPrompt,
});

export const dentalSceneVideosStep = createSceneVideoStep('generate_dental_scene_videos', {
  sceneStepNames: ['generate_dental_scene_plan_mock'],
  imageStepNames: ['generate_dental_scene_images'],
  promptBuilder: dentalAsmrVideoPrompt,
});
