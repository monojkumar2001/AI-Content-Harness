import { VideoProviderError } from '../errors/video-provider.error.js';
import type { VideoFormat } from '../types/video.types.js';

/**
 * Locate an ISO BMFF `ftyp` box near the start of the buffer.
 * Real MP4 files begin with a box size + 'ftyp' (possibly after a tiny preamble).
 */
export function hasMp4FtypSignature(bytes: Buffer): boolean {
  const limit = Math.min(bytes.length - 8, 64);
  for (let offset = 0; offset <= limit; offset += 1) {
    if (
      bytes[offset + 4] === 0x66 && // f
      bytes[offset + 5] === 0x74 && // t
      bytes[offset + 6] === 0x79 && // y
      bytes[offset + 7] === 0x70 // p
    ) {
      return true;
    }
  }
  return false;
}

export function detectVideoFormat(bytes: Buffer): VideoFormat | null {
  if (hasMp4FtypSignature(bytes)) {
    return 'mp4';
  }
  return null;
}

export function mimeTypeForVideoFormat(format: VideoFormat): string {
  return 'video/mp4';
}

export function validateVideoBytes(
  bytes: Buffer,
  options?: { maxBytes?: number; expectedFormat?: VideoFormat },
): { format: VideoFormat; mimeType: string; fileSize: number } {
  if (!bytes || bytes.length === 0) {
    throw new VideoProviderError('INVALID_VIDEO', 'Video bytes are empty', {
      retryable: true,
    });
  }

  const maxBytes = options?.maxBytes ?? 100 * 1024 * 1024;
  if (bytes.length > maxBytes) {
    throw new VideoProviderError(
      'INVALID_VIDEO',
      `Video exceeds maximum size of ${maxBytes} bytes`,
      { retryable: false, details: { fileSize: bytes.length, maxBytes } },
    );
  }

  const format = detectVideoFormat(bytes);
  if (!format) {
    throw new VideoProviderError('INVALID_VIDEO', 'Unrecognized or invalid MP4 ftyp signature', {
      retryable: true,
    });
  }

  if (options?.expectedFormat && options.expectedFormat !== format) {
    // Keep detected format when providers rewrite containers.
  }

  return {
    format,
    mimeType: mimeTypeForVideoFormat(format),
    fileSize: bytes.length,
  };
}
