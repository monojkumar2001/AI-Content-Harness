import path from 'node:path';
import { env } from '../../config/env.js';
import { getAssetsByJob } from '../../database/repositories/asset.repository.js';
import { getJobById } from '../../database/repositories/job.repository.js';
import { createLog } from '../../database/repositories/workflow-log.repository.js';
import {
  ensureAssemblyWorkDir,
  ensureFinalAssetsDir,
  buildUniqueFinalFilename,
  resolveFinalWritePath,
  toStorageRelativePath,
  videoAssemblyService,
  FfmpegError,
  detectFfmpegAvailability,
} from '../../media/ffmpeg/index.js';
import { assetService } from '../../modules/assets/asset.service.js';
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
      message: 'final_video_cancelled',
      metadata: { reason: 'job_cancelled' },
    });
    throw new FfmpegError('CANCELLED', 'Job cancelled during final video assembly', {
      retryable: false,
    });
  }
}

function findExistingFinalAsset(jobId: string) {
  const assets = getAssetsByJob(jobId);
  for (const asset of assets) {
    if (asset.file_type !== 'video') continue;
    const metadata = asset.metadata
      ? parseJson<Record<string, unknown>>(asset.metadata, {})
      : {};
    if (metadata.assetRole === 'final_video' || metadata.asset_role === 'final_video') {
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
        sceneCount: typeof metadata.sceneCount === 'number' ? metadata.sceneCount : null,
        sourceVideoAssetIds: Array.isArray(metadata.sourceVideoAssetIds)
          ? metadata.sourceVideoAssetIds
          : [],
        isMockFixture: false,
      };
    }
  }
  return null;
}

function collectSceneVideoClips(jobId: string, projectId: string) {
  const assets = getAssetsByJob(jobId);
  const clips = [];

  for (const asset of assets) {
    if (asset.file_type !== 'video') continue;
    if (asset.project_id !== projectId) {
      throw new FfmpegError('INVALID_INPUT', 'Video asset project mismatch', {
        retryable: false,
        details: { assetId: asset.id },
      });
    }
    if (asset.job_id !== jobId) {
      throw new FfmpegError('INVALID_INPUT', 'Video asset job mismatch', {
        retryable: false,
        details: { assetId: asset.id },
      });
    }

    const metadata = asset.metadata
      ? parseJson<Record<string, unknown>>(asset.metadata, {})
      : {};
    if (metadata.assetRole === 'final_video' || metadata.asset_role === 'final_video') {
      continue;
    }

    const sceneNumber =
      typeof metadata.sceneNumber === 'number'
        ? metadata.sceneNumber
        : typeof metadata.scene_number === 'number'
          ? metadata.scene_number
          : null;
    if (sceneNumber == null) {
      continue;
    }

    const absolutePath = path.isAbsolute(asset.file_path)
      ? asset.file_path
      : path.join(storageRoot(), asset.file_path);

    clips.push({
      sceneNumber,
      absolutePath,
      assetId: asset.id,
      durationSeconds:
        typeof metadata.durationSeconds === 'number'
          ? metadata.durationSeconds
          : typeof metadata.duration_seconds === 'number'
            ? metadata.duration_seconds
            : null,
      width: typeof metadata.width === 'number' ? metadata.width : null,
      height: typeof metadata.height === 'number' ? metadata.height : null,
      isMockFixture: metadata.isMockFixture === true || metadata.mockFixture === true,
    });
  }

  return clips;
}

export function createAssemblyStep(stepName: string): WorkflowStepDefinition {
  return {
    name: stepName,
    async execute(context) {
      assertNotCancelled(context, stepName);

      const existing = findExistingFinalAsset(context.job.id);
      if (existing) {
        createLog({
          jobId: context.job.id,
          stepName,
          level: 'info',
          message: 'final_video_reused',
          metadata: { assetId: existing.assetId },
        });
        return {
          output: {
            finalVideo: existing,
            _assembly: {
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
        throw new FfmpegError(
          'NOT_AVAILABLE',
          'FFmpeg/FFprobe are required for final video assembly',
          { retryable: false },
        );
      }

      const clips = collectSceneVideoClips(context.job.id, context.project.id);
      if (clips.length === 0) {
        throw new FfmpegError('INVALID_INPUT', 'No scene video assets found for assembly', {
          retryable: false,
        });
      }

      // Expected scene count from prior video step when available.
      const videoStepOutput =
        context.previousOutputs.generate_scene_videos ??
        context.previousOutputs.generate_dental_scene_videos ??
        context.previousOutputs.render_bundai_template;
      const expectedCount =
        typeof videoStepOutput?.videoCount === 'number'
          ? videoStepOutput.videoCount
          : clips.length;
      if (clips.length < expectedCount) {
        throw new FfmpegError(
          'INVALID_INPUT',
          `Missing scene videos for assembly: found ${clips.length}, expected ${expectedCount}`,
          { retryable: false },
        );
      }

      const controller = new AbortController();
      const cancelWatcher = setInterval(() => {
        const latest = getJobById(context.job.id);
        if (latest?.status === 'cancelled') {
          controller.abort();
        }
      }, 500);

      let workDir: string | null = null;
      try {
        await ensureFinalAssetsDir(context.project.id, context.job.id);
        workDir = await ensureAssemblyWorkDir(context.project.id, context.job.id);
        const filename = buildUniqueFinalFilename();
        const outputPath = resolveFinalWritePath(
          context.project.id,
          context.job.id,
          filename,
        );

        createLog({
          jobId: context.job.id,
          stepName,
          level: 'info',
          message: 'final_video_assembly_started',
          metadata: {
            sceneCount: clips.length,
            fitPolicy: env.VIDEO_ASSEMBLY_FIT_POLICY,
          },
        });

        const result = await videoAssemblyService.assemble({
          projectId: context.project.id,
          jobId: context.job.id,
          clips,
          workDir,
          outputPath,
          timeoutMs: env.FFMPEG_TIMEOUT_MS,
          signal: controller.signal,
          target: {
            fps: env.VIDEO_ASSEMBLY_DEFAULT_FPS,
            codec: env.VIDEO_ASSEMBLY_DEFAULT_CODEC,
            preset: env.VIDEO_ASSEMBLY_DEFAULT_PRESET,
            crf: env.VIDEO_ASSEMBLY_DEFAULT_CRF,
            fitPolicy: env.VIDEO_ASSEMBLY_FIT_POLICY,
          },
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
            assetRole: 'final_video',
            format: result.format,
            codec: result.codec,
            width: result.width,
            height: result.height,
            fps: result.fps,
            durationSeconds: result.durationSeconds,
            fileSize: result.fileSize,
            sceneCount: result.sceneCount,
            sourceVideoAssetIds: result.sourceVideoAssetIds,
            generationTimestamp: new Date().toISOString(),
            normalized: result.normalized,
            isMockFixture: false,
            validationStatus: 'valid',
          },
        });

        createLog({
          jobId: context.job.id,
          stepName,
          level: 'info',
          message: 'final_video_saved',
          metadata: {
            assetId: asset.id,
            sceneCount: result.sceneCount,
            durationSeconds: result.durationSeconds,
            fileSize: result.fileSize,
            normalized: result.normalized,
          },
        });

        return {
          output: {
            finalVideo: {
              assetId: asset.id,
              filename: asset.filename,
              filePath: asset.filePath,
              reused: false,
              provider: 'ffmpeg',
              model: 'local-ffmpeg',
              width: result.width,
              height: result.height,
              durationSeconds: result.durationSeconds,
              sceneCount: result.sceneCount,
              sourceVideoAssetIds: result.sourceVideoAssetIds,
              isMockFixture: false,
            },
            _assembly: {
              provider: 'ffmpeg',
              model: 'local-ffmpeg',
              normalized: result.normalized,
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
          message: 'final_video_failed',
          metadata: {
            code: error instanceof FfmpegError ? error.code : 'UNKNOWN',
            error: error instanceof Error ? error.message : String(error),
          },
        });
        throw error;
      } finally {
        clearInterval(cancelWatcher);
        if (workDir) {
          await videoAssemblyService.cleanupWorkDir(workDir).catch(() => undefined);
        }
      }
    },
  };
}

export const generalFinalAssemblyStep = createAssemblyStep('assemble_final_video');
export const dentalFinalAssemblyStep = createAssemblyStep('assemble_dental_final_video');
