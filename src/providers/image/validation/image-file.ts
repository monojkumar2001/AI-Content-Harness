import { ImageProviderError } from '../errors/image-provider.error.js';
import type { ImageFormat } from '../types/image.types.js';

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_SIG = Buffer.from([0xff, 0xd8, 0xff]);

export function detectImageFormat(bytes: Buffer): ImageFormat | null {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(PNG_SIG)) {
    return 'png';
  }
  if (bytes.length >= 3 && bytes.subarray(0, 3).equals(JPEG_SIG)) {
    return 'jpeg';
  }
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

export function mimeTypeForFormat(format: ImageFormat): string {
  if (format === 'jpeg') return 'image/jpeg';
  if (format === 'webp') return 'image/webp';
  return 'image/png';
}

export function validateImageBytes(
  bytes: Buffer,
  options?: { maxBytes?: number; expectedFormat?: ImageFormat },
): { format: ImageFormat; mimeType: string; fileSize: number } {
  if (!bytes || bytes.length === 0) {
    throw new ImageProviderError('INVALID_IMAGE', 'Image bytes are empty', {
      retryable: true,
    });
  }

  const maxBytes = options?.maxBytes ?? 15 * 1024 * 1024;
  if (bytes.length > maxBytes) {
    throw new ImageProviderError(
      'INVALID_IMAGE',
      `Image exceeds maximum size of ${maxBytes} bytes`,
      { retryable: false, details: { fileSize: bytes.length, maxBytes } },
    );
  }

  const format = detectImageFormat(bytes);
  if (!format) {
    throw new ImageProviderError('INVALID_IMAGE', 'Unrecognized or invalid image signature', {
      retryable: true,
    });
  }

  if (options?.expectedFormat && options.expectedFormat !== format) {
    // Soft mismatch is allowed when providers rewrite format; keep detected format.
  }

  return {
    format,
    mimeType: mimeTypeForFormat(format),
    fileSize: bytes.length,
  };
}
