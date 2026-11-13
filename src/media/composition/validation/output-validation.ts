import { access, open, stat } from 'node:fs/promises';
import { env } from '../../../config/env.js';
import { hasMp4FtypSignature } from '../../../providers/video/validation/video-file.js';
import { probeMedia } from '../../ffmpeg/services/ffprobe.service.js';
import { CompositionError } from '../errors/composition.error.js';
import type { CompositionConfig } from '../types/composition.types.js';

async function readFileHead(filePath: string, bytes = 64): Promise<Buffer> {
  const handle = await open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(bytes);
    const { bytesRead } = await handle.read(buffer, 0, bytes, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

export async function validateRenderedOutput(options: {
  outputPath: string;
  config: CompositionConfig;
  expectAudio: boolean;
  expectSubtitleStream: boolean;
  signal?: AbortSignal;
}): Promise<{
  fileSize: number;
  width: number;
  height: number;
  fps: number;
  durationSeconds: number;
  hasAudio: boolean;
  hasSubtitleStream: boolean;
}> {
  try {
    await access(options.outputPath);
  } catch {
    throw new CompositionError('INVALID_OUTPUT', 'Rendered output file is missing', {
      retryable: true,
    });
  }

  const info = await stat(options.outputPath);
  if (!info.isFile() || info.size <= 0) {
    throw new CompositionError('INVALID_OUTPUT', 'Rendered output is empty or incomplete', {
      retryable: true,
      details: { size: info.size },
    });
  }
  if (info.size > env.COMPOSITION_MAX_OUTPUT_BYTES) {
    throw new CompositionError(
      'INVALID_OUTPUT',
      `Rendered output exceeds maximum size of ${env.COMPOSITION_MAX_OUTPUT_BYTES} bytes`,
      { retryable: false, details: { size: info.size } },
    );
  }

  const head = await readFileHead(options.outputPath, 64);
  if (!hasMp4FtypSignature(head)) {
    throw new CompositionError('INVALID_OUTPUT', 'Rendered output missing MP4 ftyp signature', {
      retryable: true,
    });
  }

  const probe = await probeMedia(options.outputPath, {
    ...(options.signal ? { signal: options.signal } : {}),
  });

  if (!probe.hasVideo) {
    throw new CompositionError('INVALID_OUTPUT', 'Rendered output has no video stream', {
      retryable: true,
    });
  }
  if (!(probe.durationSeconds > 0)) {
    throw new CompositionError(
      'INVALID_OUTPUT',
      'Rendered output duration must be greater than zero',
      { retryable: true, details: { durationSeconds: probe.durationSeconds } },
    );
  }
  if (!(probe.width && probe.height && probe.width > 0 && probe.height > 0)) {
    throw new CompositionError('INVALID_OUTPUT', 'Rendered output has invalid dimensions', {
      retryable: true,
    });
  }

  if (options.expectAudio && !probe.hasAudio) {
    throw new CompositionError(
      'INVALID_OUTPUT',
      'Rendered output is missing required audio stream',
      { retryable: true },
    );
  }

  if (options.expectSubtitleStream && !probe.hasSubtitles) {
    throw new CompositionError(
      'INVALID_OUTPUT',
      'Rendered output is missing required embedded subtitle stream',
      { retryable: true },
    );
  }

  return {
    fileSize: info.size,
    width: probe.width,
    height: probe.height,
    fps: probe.fps ?? options.config.targetFps,
    durationSeconds: probe.durationSeconds,
    hasAudio: probe.hasAudio,
    hasSubtitleStream: probe.hasSubtitles,
  };
}
