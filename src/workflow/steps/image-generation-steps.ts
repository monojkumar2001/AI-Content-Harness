import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { env } from '../../config/env.js';
import { createLog } from '../../database/repositories/workflow-log.repository.js';
import { getAssetById, getAssetsByJob } from '../../database/repositories/asset.repository.js';
import { storageRoot } from '../../storage/paths.js';
import { assetService } from '../../modules/assets/asset.service.js';
import { dentalAsmrImagePrompt } from '../../prompts/dental-asmr/image.prompt.js';
import { generalImagePrompt } from '../../prompts/general/image.prompt.js';
import { ImageProviderError } from '../../providers/image/errors/image-provider.error.js';
import { imageProviderService } from '../../providers/image/services/image-provider.service.js';
import {
  buildUniqueImageFilename,
  writeImageAssetFile,
} from '../../providers/image/storage/image-storage.js';
import type { ImageAspectRatio } from '../../providers/image/types/image.types.js';
import { validateImageBytes } from '../../providers/image/validation/image-file.js';
import { parseJson } from '../../utils/json.js';
import type { WorkflowContext, WorkflowStepDefinition } from '../types/workflow.types.js';

interface SceneLike {
  scene_number: number;
  visual_description: string;
  on_screen_text?: string;
  narration?: string;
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
  throw new Error('Scene plan output missing; cannot generate scene images');
}

function resolveAspectRatio(context: WorkflowContext): ImageAspectRatio {
  const settings = parseJson<Record<string, unknown>>(context.project.settings, {});
  const fromSettings = settings.aspectRatio ?? settings.aspect_ratio;
  if (
    fromSettings === '9:16' ||
    fromSettings === '16:9' ||
    fromSettings === '1:1' ||
    fromSettings === '4:5' ||
    fromSettings === '3:4'
  ) {
    return fromSettings;
  }
  return env.IMAGE_DEFAULT_ASPECT_RATIO;
}

function absAssetPath(filePath: string): string {
  return path.isAbsolute(filePath) ? filePath : path.join(storageRoot(), filePath);
}

function resolveCharacterAsset(context: WorkflowContext) {
  const id = context.inputData.characterImageAssetId;
  if (typeof id !== 'string' || !id.trim()) return null;
  const asset = getAssetById(id);
  if (!asset || asset.project_id !== context.project.id || asset.file_type !== 'image') {
    return null;
  }
  const metadata = asset.metadata
    ? parseJson<Record<string, unknown>>(asset.metadata, {})
    : {};
  if (metadata.role !== 'character_reference' && metadata.assetRole !== 'character_reference') {
    return null;
  }
  return asset;
}

function findExistingSceneAsset(jobId: string, sceneNumber: number) {
  const assets = getAssetsByJob(jobId);
  for (const asset of assets) {
    if (asset.file_type !== 'image') continue;
    const metadata = asset.metadata
      ? parseJson<Record<string, unknown>>(asset.metadata, {})
      : {};
    if (metadata.sceneNumber === sceneNumber || metadata.scene_number === sceneNumber) {
      return {
        assetId: asset.id,
        filename: asset.filename,
        filePath: asset.file_path,
        sceneNumber,
        reused: true as const,
        provider: typeof metadata.provider === 'string' ? metadata.provider : null,
        model: typeof metadata.model === 'string' ? metadata.model : null,
        width: typeof metadata.width === 'number' ? metadata.width : null,
        height: typeof metadata.height === 'number' ? metadata.height : null,
        format: typeof metadata.format === 'string' ? metadata.format : null,
        fileSize: asset.file_size,
        durationMs: typeof metadata.generationDurationMs === 'number'
          ? metadata.generationDurationMs
          : null,
        prompt: typeof metadata.prompt === 'string' ? metadata.prompt : null,
      };
    }
  }
  return null;
}

function createSceneImageStep(
  stepName: string,
  options: {
    sceneStepNames: string[];
    promptBuilder: typeof generalImagePrompt;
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
      const previousVisualHints: string[] = [];
      const character = resolveCharacterAsset(context);

      for (const scene of scenes) {
        const existing = findExistingSceneAsset(context.job.id, scene.scene_number);
        if (existing) {
          generated.push(existing);
          if (scene.visual_description) {
            previousVisualHints.push(scene.visual_description);
          }
          createLog({
            jobId: context.job.id,
            stepName,
            level: 'info',
            message: 'scene_image_reused',
            metadata: { sceneNumber: scene.scene_number, assetId: existing.assetId },
          });
          continue;
        }

        if (character) {
          const bytes = await readFile(absAssetPath(character.file_path));
          const validated = validateImageBytes(bytes, { maxBytes: env.IMAGE_MAX_FILE_BYTES });
          const filename = buildUniqueImageFilename(scene.scene_number, validated.format);
          const written = await writeImageAssetFile({
            projectId: context.project.id,
            jobId: context.job.id,
            filename,
            bytes,
          });
          const asset = assetService.create({
            projectId: context.project.id,
            jobId: context.job.id,
            filename: written.filename,
            originalFilename: character.original_filename,
            filePath: written.relativePath,
            fileType: 'image',
            mimeType: validated.mimeType,
            fileSize: validated.fileSize,
            metadata: {
              provider: 'upload',
              model: 'character-lock',
              sceneNumber: scene.scene_number,
              format: validated.format,
              aspectRatio,
              characterLocked: true,
              sourceCharacterAssetId: character.id,
              isMockFixture: false,
            },
          });
          generated.push({
            assetId: asset.id,
            filename: asset.filename,
            filePath: asset.filePath,
            sceneNumber: scene.scene_number,
            reused: false,
            provider: 'upload',
            model: 'character-lock',
            format: validated.format,
            fileSize: validated.fileSize,
            prompt: scene.visual_description,
            characterLocked: true,
          });
          if (scene.visual_description) {
            previousVisualHints.push(scene.visual_description);
          }
          createLog({
            jobId: context.job.id,
            stepName,
            level: 'info',
            message: 'scene_image_character_locked',
            metadata: {
              sceneNumber: scene.scene_number,
              assetId: asset.id,
              sourceCharacterAssetId: character.id,
            },
          });
          continue;
        }

        const built = options.promptBuilder({
          topic,
          targetPlatform: context.project.platform,
          language,
          ...(tone ? { tone } : {}),
          aspectRatio,
          sceneNumber: scene.scene_number,
          visualDescription: scene.visual_description,
          ...(scene.on_screen_text ? { onScreenText: scene.on_screen_text } : {}),
          ...(scene.narration ? { narration: scene.narration } : {}),
          previousVisualHints: [...previousVisualHints],
        });

        const requestId = `${context.job.id}:${stepName}:scene:${scene.scene_number}`;

        let imageResult;
        try {
          imageResult = await imageProviderService.generateImage({
            prompt: built.prompt,
            negativePrompt: built.negativePrompt,
            aspectRatio,
            outputFormat: env.IMAGE_DEFAULT_FORMAT,
            quality: env.IMAGE_DEFAULT_QUALITY,
            requestId,
            timeoutMs: env.IMAGE_TIMEOUT_MS,
            metadata: {
              jobId: context.job.id,
              projectId: context.project.id,
              sceneNumber: scene.scene_number,
            },
          });
        } catch (error) {
          createLog({
            jobId: context.job.id,
            stepName,
            level: 'error',
            message: 'scene_image_failed',
            metadata: {
              sceneNumber: scene.scene_number,
              code: error instanceof ImageProviderError ? error.code : 'UNKNOWN',
              error: error instanceof Error ? error.message : String(error),
            },
          });
          throw error;
        }

        const validated = validateImageBytes(imageResult.bytes, {
          maxBytes: env.IMAGE_MAX_FILE_BYTES,
        });
        const filename = buildUniqueImageFilename(scene.scene_number, validated.format);
        const written = await writeImageAssetFile({
          projectId: context.project.id,
          jobId: context.job.id,
          filename,
          bytes: imageResult.bytes,
        });

        const asset = assetService.create({
          projectId: context.project.id,
          jobId: context.job.id,
          filename: written.filename,
          originalFilename: written.filename,
          filePath: written.relativePath,
          fileType: 'image',
          mimeType: validated.mimeType,
          fileSize: validated.fileSize,
          metadata: {
            provider: imageResult.provider,
            model: imageResult.model,
            prompt: built.prompt,
            negativePrompt: built.negativePrompt,
            sceneNumber: scene.scene_number,
            width: imageResult.width,
            height: imageResult.height,
            format: validated.format,
            aspectRatio,
            generationTimestamp: imageResult.finishedAt,
            generationDurationMs: imageResult.durationMs,
            usage: imageResult.usage,
            validationStatus: 'valid',
          },
        });

        generated.push({
          assetId: asset.id,
          filename: asset.filename,
          filePath: asset.filePath,
          sceneNumber: scene.scene_number,
          reused: false,
          provider: imageResult.provider,
          model: imageResult.model,
          width: imageResult.width,
          height: imageResult.height,
          format: validated.format,
          fileSize: validated.fileSize,
          durationMs: imageResult.durationMs,
          prompt: built.prompt,
          usage: imageResult.usage,
        });

        previousVisualHints.push(scene.visual_description);

        createLog({
          jobId: context.job.id,
          stepName,
          level: 'info',
          message: 'scene_image_saved',
          metadata: {
            sceneNumber: scene.scene_number,
            assetId: asset.id,
            provider: imageResult.provider,
            model: imageResult.model,
            fileSize: validated.fileSize,
          },
        });
      }

      if (generated.length !== scenes.length) {
        throw new Error(
          `Image step incomplete: expected ${scenes.length} images, got ${generated.length}`,
        );
      }

      const provider = imageProviderService.getProvider();
      return {
        output: {
          imageCount: generated.length,
          images: generated,
          _image: {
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

export const generalSceneImagesStep = createSceneImageStep('generate_scene_images', {
  sceneStepNames: ['generate_scene_plan_mock'],
  promptBuilder: generalImagePrompt,
});

export const dentalSceneImagesStep = createSceneImageStep('generate_dental_scene_images', {
  sceneStepNames: ['generate_dental_scene_plan_mock'],
  promptBuilder: dentalAsmrImagePrompt,
});
