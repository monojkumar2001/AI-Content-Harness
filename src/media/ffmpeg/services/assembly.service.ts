import { access, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { env } from '../../../config/env.js';
import { storageRoot } from '../../../storage/paths.js';
import { FfmpegError } from '../errors/ffmpeg.error.js';
import { cleanupDir } from '../storage/final-storage.js';
import type {
  AssemblyRequest,
  AssemblyResult,
  AssemblyTarget,
  ProbeResult,
} from '../types/ffmpeg.types.js';
import {
  buildConcatDemuxerArgs,
  buildNormalizeArgs,
  toConcatListEntry,
} from '../utils/command-builder.js';
import { assertDiskSpaceError, withFfmpegSlot } from '../utils/concurrency.js';
import { getFfmpegRunner } from '../utils/process-runner.js';
import {
  assertReadableVideoFiles,
  rejectMockFixtures,
  sortAndValidateSceneOrder,
} from '../validation/input-validation.js';
import { validateAssembledOutput } from '../validation/output-validation.js';
import { detectFfmpegAvailability } from './ffmpeg-availability.service.js';
import { probeMedia } from './ffprobe.service.js';

function defaultTarget(partial?: Partial<AssemblyTarget>): AssemblyTarget {
  const aspect = env.VIDEO_ASSEMBLY_DEFAULT_ASPECT_RATIO;
  const dims =
    aspect === '16:9'
      ? { width: 1920, height: 1080 }
      : aspect === '1:1'
        ? { width: 1080, height: 1080 }
        : { width: 1080, height: 1920 };

  return {
    width: partial?.width ?? dims.width,
    height: partial?.height ?? dims.height,
    fps: partial?.fps ?? env.VIDEO_ASSEMBLY_DEFAULT_FPS,
    codec: partial?.codec ?? env.VIDEO_ASSEMBLY_DEFAULT_CODEC,
    preset: partial?.preset ?? env.VIDEO_ASSEMBLY_DEFAULT_PRESET,
    crf: partial?.crf ?? env.VIDEO_ASSEMBLY_DEFAULT_CRF,
    pixelFormat: partial?.pixelFormat ?? 'yuv420p',
    fitPolicy: partial?.fitPolicy ?? 'contain',
    format: 'mp4',
  };
}

function streamsCompatible(probes: ProbeResult[], target: AssemblyTarget): boolean {
  if (probes.length === 0) return false;
  return probes.every((probe) => {
    if (!probe.hasVideo) return false;
    if (probe.width !== target.width || probe.height !== target.height) return false;
    const video = probe.streams.find((s) => s.codecType === 'video');
    if (!video?.codecName) return false;
    // H.264 family only for stream copy.
    if (!['h264', 'avc1', 'libx264'].includes(video.codecName)) return false;
    if (probe.fps && Math.abs(probe.fps - target.fps) > 0.5) return false;
    return true;
  });
}

export class VideoAssemblyService {
  async assemble(request: AssemblyRequest): Promise<AssemblyResult> {
    const availability = await detectFfmpegAvailability();
    if (!availability.ready) {
      throw new FfmpegError(
        'NOT_AVAILABLE',
        'FFmpeg/FFprobe are not available for video assembly',
        { retryable: false },
      );
    }

    const sorted = sortAndValidateSceneOrder(request.clips);
    rejectMockFixtures(sorted);
    await assertReadableVideoFiles(sorted, storageRoot());

    const target = defaultTarget(request.target);
    const timeoutMs = request.timeoutMs ?? env.FFMPEG_TIMEOUT_MS;
    const runner = getFfmpegRunner();
    const workDir = request.workDir;
    const outputPath = request.outputPath;

    try {
      await access(path.dirname(outputPath));
    } catch {
      throw new FfmpegError('STORAGE', 'Output directory does not exist', {
        retryable: false,
        details: { outputPath },
      });
    }

    return withFfmpegSlot(async () => {
      try {
        if (request.signal?.aborted) {
          throw new FfmpegError('CANCELLED', 'Assembly cancelled before start', {
            retryable: false,
          });
        }

        const probes: ProbeResult[] = [];
        for (const clip of sorted) {
          const probe = await probeMedia(clip.absolutePath, {
            timeoutMs: Math.min(60_000, timeoutMs),
            ...(request.signal ? { signal: request.signal } : {}),
          });
          if (!probe.hasVideo || !(probe.durationSeconds > 0)) {
            throw new FfmpegError(
              'INVALID_INPUT',
              `Scene ${clip.sceneNumber} is not a valid video stream`,
              { retryable: false, details: { assetId: clip.assetId } },
            );
          }
          probes.push(probe);
        }

        const canCopy = streamsCompatible(probes, target);
        let normalized = false;
        const concatInputs: string[] = [];

        if (canCopy) {
          for (const clip of sorted) {
            concatInputs.push(clip.absolutePath);
          }
        } else {
          normalized = true;
          for (const [index, clip] of sorted.entries()) {
            if (request.signal?.aborted) {
              throw new FfmpegError('CANCELLED', 'Assembly cancelled during normalization', {
                retryable: false,
              });
            }
            const normalizedPath = path.join(
              workDir,
              `normalized-scene-${clip.sceneNumber}-${index}.mp4`,
            );
            await runner.run(
              'ffmpeg',
              buildNormalizeArgs({
                inputPath: clip.absolutePath,
                outputPath: normalizedPath,
                target,
              }),
              {
                timeoutMs,
                ...(request.signal ? { signal: request.signal } : {}),
                cwd: workDir,
              },
            );
            concatInputs.push(normalizedPath);
          }
        }

        const concatListPath = path.join(workDir, 'concat.txt');
        await writeFile(
          concatListPath,
          `${concatInputs.map((p) => toConcatListEntry(p)).join('\n')}\n`,
          'utf8',
        );

        const partialOutput = `${outputPath}.partial.mp4`;
        await runner.run(
          'ffmpeg',
          buildConcatDemuxerArgs({
            concatListPath,
            outputPath: partialOutput,
            copy: canCopy,
            target,
          }),
          {
            timeoutMs,
            ...(request.signal ? { signal: request.signal } : {}),
            cwd: workDir,
          },
        );

        // Move partial into final path without touching source clips.
        const { rename, unlink } = await import('node:fs/promises');
        try {
          await access(outputPath);
          throw new FfmpegError('STORAGE', 'Refusing to overwrite existing final video', {
            retryable: false,
            details: { outputPath },
          });
        } catch (error) {
          if (error instanceof FfmpegError) throw error;
        }

        await rename(partialOutput, outputPath);
        await unlink(partialOutput).catch(() => undefined);

        const validated = await validateAssembledOutput({
          outputPath,
          target,
          ...(request.signal ? { signal: request.signal } : {}),
        });

        return {
          outputPath,
          width: target.width,
          height: target.height,
          fps: target.fps,
          durationSeconds: validated.probe.durationSeconds,
          fileSize: validated.fileSize,
          codec: target.codec,
          format: 'mp4',
          sceneCount: sorted.length,
          sourceVideoAssetIds: sorted.map((c) => c.assetId),
          normalized,
          probe: validated.probe,
        };
      } catch (error) {
        try {
          assertDiskSpaceError(error);
        } catch (diskError) {
          throw diskError;
        }
        throw error;
      }
    });
  }

  async cleanupWorkDir(workDir: string): Promise<void> {
    await cleanupDir(workDir);
  }
}

export const videoAssemblyService = new VideoAssemblyService();
