import { access, open, stat } from 'node:fs/promises';
import { env } from '../../../config/env.js';
import { hasMp4FtypSignature } from '../../../providers/video/validation/video-file.js';
import { FfmpegError } from '../errors/ffmpeg.error.js';
import type { AssemblyTarget, ProbeResult } from '../types/ffmpeg.types.js';
import { probeMedia } from '../services/ffprobe.service.js';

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

export async function validateAssembledOutput(options: {
  outputPath: string;
  target: AssemblyTarget;
  signal?: AbortSignal;
}): Promise<{ fileSize: number; probe: ProbeResult }> {
  try {
    await access(options.outputPath);
  } catch {
    throw new FfmpegError('INVALID_OUTPUT', 'Assembled output file is missing', {
      retryable: true,
    });
  }

  const info = await stat(options.outputPath);
  if (!info.isFile() || info.size <= 0) {
    throw new FfmpegError('INVALID_OUTPUT', 'Assembled output is empty', {
      retryable: true,
      details: { size: info.size },
    });
  }

  if (info.size > env.VIDEO_ASSEMBLY_MAX_OUTPUT_BYTES) {
    throw new FfmpegError(
      'INVALID_OUTPUT',
      `Assembled output exceeds maximum size of ${env.VIDEO_ASSEMBLY_MAX_OUTPUT_BYTES} bytes`,
      { retryable: false, details: { size: info.size } },
    );
  }

  const head = await readFileHead(options.outputPath, 64);
  if (!hasMp4FtypSignature(head)) {
    throw new FfmpegError('INVALID_OUTPUT', 'Assembled output missing MP4 ftyp signature', {
      retryable: true,
    });
  }

  const probe = await probeMedia(options.outputPath, {
    ...(options.signal ? { signal: options.signal } : {}),
  });

  if (!probe.hasVideo) {
    throw new FfmpegError('INVALID_OUTPUT', 'Assembled output has no video stream', {
      retryable: true,
    });
  }
  if (!(probe.durationSeconds > 0)) {
    throw new FfmpegError('INVALID_OUTPUT', 'Assembled output duration must be greater than zero', {
      retryable: true,
      details: { durationSeconds: probe.durationSeconds },
    });
  }
  if (probe.width !== options.target.width || probe.height !== options.target.height) {
    throw new FfmpegError(
      'INVALID_OUTPUT',
      `Assembled output dimensions ${probe.width}x${probe.height} do not match target ${options.target.width}x${options.target.height}`,
      { retryable: true },
    );
  }

  return { fileSize: info.size, probe };
}
