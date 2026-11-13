import { access } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { logger } from '../../logger.js';
import type { ScriptDocument, SubtitleCue } from '../../core/types.js';
import { storageService } from '../../storage/service.js';

export interface RenderInput {
  jobId: string;
  script: ScriptDocument;
  imagePaths: string[];
  subtitles: SubtitleCue[];
}

export interface RenderOutput {
  derivedVideoPath: string;
  srtPath: string;
  concatListPath: string;
  durationSec: number;
  usedFfmpeg: boolean;
}

async function ffmpegAvailable(): Promise<boolean> {
  try {
    await execa('ffmpeg', ['-version']);
    return true;
  } catch {
    return false;
  }
}

function toSrtTimestamp(totalSec: number): string {
  const ms = Math.round(totalSec * 1000);
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  const seconds = Math.floor((ms % 60_000) / 1000);
  const millis = ms % 1000;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

export function buildSrt(cues: SubtitleCue[]): string {
  return cues
    .map((cue, index) => {
      return `${index + 1}\n${toSrtTimestamp(cue.startSec)} --> ${toSrtTimestamp(cue.endSec)}\n${cue.text}\n`;
    })
    .join('\n');
}

/**
 * Renders a vertical short. If FFmpeg is unavailable, writes a deterministic
 * placeholder export metadata file so pipelines remain testable.
 */
export async function renderWithFfmpeg(input: RenderInput): Promise<RenderOutput> {
  await storageService.ensureJobDirs(input.jobId);

  const durationSec = input.script.scenes.reduce((sum, scene) => sum + scene.durationSec, 0);
  const srtPath = await storageService.writeText(
    input.jobId,
    'derived',
    'subtitles.srt',
    buildSrt(input.subtitles),
  );

  const concatLines = input.imagePaths
    .map((imagePath, index) => {
      const scene = input.script.scenes[index];
      const duration = scene?.durationSec ?? 3;
      const abs = path.resolve(imagePath).replace(/\\/g, '/');
      return `file '${abs}'\nduration ${duration}`;
    })
    .join('\n');

  const concatListPath = await storageService.writeText(
    input.jobId,
    'derived',
    'concat.txt',
    `${concatLines}\n`,
  );

  const derivedVideoPath = storageService.resolveWritePath(
    input.jobId,
    'derived',
    'preview.mp4',
  );

  const hasFfmpeg = await ffmpegAvailable();
  if (!hasFfmpeg) {
    logger.warn({ jobId: input.jobId }, 'FFmpeg not found; writing placeholder render artifact');
    await storageService.writeJson(input.jobId, 'derived', 'preview.mp4.placeholder.json', {
      note: 'FFmpeg binary not available on PATH',
      durationSec,
      imageCount: input.imagePaths.length,
      srtPath,
    });
    return {
      derivedVideoPath: storageService.resolveWritePath(
        input.jobId,
        'derived',
        'preview.mp4.placeholder.json',
      ),
      srtPath,
      concatListPath,
      durationSec,
      usedFfmpeg: false,
    };
  }

  // Still-image slideshow → H.264 vertical video
  await execa(
    'ffmpeg',
    [
      '-y',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      concatListPath,
      '-vf',
      'scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,format=yuv420p',
      '-r',
      '30',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      derivedVideoPath,
    ],
    { stdio: 'pipe' },
  );

  await access(derivedVideoPath);
  logger.info({ jobId: input.jobId, derivedVideoPath }, 'FFmpeg render complete');

  return {
    derivedVideoPath,
    srtPath,
    concatListPath,
    durationSec,
    usedFfmpeg: true,
  };
}

export async function exportFinal(jobId: string, derivedVideoPath: string): Promise<string> {
  const exportPath = storageService.resolveWritePath(jobId, 'export', 'final.mp4');
  const { copyFile } = await import('node:fs/promises');
  try {
    await copyFile(derivedVideoPath, exportPath);
  } catch {
    // Placeholder JSON path when FFmpeg was missing
    const placeholderExport = storageService.resolveWritePath(
      jobId,
      'export',
      'final.placeholder.json',
    );
    await copyFile(derivedVideoPath, placeholderExport);
    return placeholderExport;
  }
  return exportPath;
}
