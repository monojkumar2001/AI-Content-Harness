import { TtsProviderError } from '../errors/tts-provider.error.js';
import type { TtsAudioFormat } from '../types/tts.types.js';

export function detectAudioFormat(bytes: Buffer): TtsAudioFormat | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0) {
    return 'mp3';
  }
  if (
    bytes.length >= 3 &&
    bytes[0] === 0x49 &&
    bytes[1] === 0x44 &&
    bytes[2] === 0x33
  ) {
    return 'mp3'; // ID3-tagged MP3
  }
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WAVE'
  ) {
    return 'wav';
  }
  if (bytes.length >= 4 && bytes.subarray(0, 4).toString('ascii') === 'fLaC') {
    return 'flac';
  }
  if (bytes.length >= 4 && bytes.subarray(0, 4).toString('ascii') === 'OggS') {
    return 'opus';
  }
  // AAC ADTS
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1]! & 0xf6) === 0xf0) {
    return 'aac';
  }
  return null;
}

export function mimeTypeForAudioFormat(format: TtsAudioFormat): string {
  switch (format) {
    case 'wav':
      return 'audio/wav';
    case 'opus':
      return 'audio/opus';
    case 'aac':
      return 'audio/aac';
    case 'flac':
      return 'audio/flac';
    case 'pcm':
      return 'audio/L16';
    case 'mp3':
    default:
      return 'audio/mpeg';
  }
}

export function validateAudioBytes(
  bytes: Buffer,
  options?: { maxBytes?: number; allowPcmMock?: boolean },
): { format: TtsAudioFormat; mimeType: string; fileSize: number } {
  if (!bytes || bytes.length === 0) {
    throw new TtsProviderError('INVALID_AUDIO', 'Audio bytes are empty', { retryable: true });
  }
  const maxBytes = options?.maxBytes ?? 25 * 1024 * 1024;
  if (bytes.length > maxBytes) {
    throw new TtsProviderError(
      'INVALID_AUDIO',
      `Audio exceeds maximum size of ${maxBytes} bytes`,
      { retryable: false, details: { fileSize: bytes.length, maxBytes } },
    );
  }

  const format = detectAudioFormat(bytes);
  if (!format) {
    // Raw PCM mock fixtures are allowed only when explicitly opted in.
    if (options?.allowPcmMock) {
      return {
        format: 'pcm',
        mimeType: mimeTypeForAudioFormat('pcm'),
        fileSize: bytes.length,
      };
    }
    throw new TtsProviderError('INVALID_AUDIO', 'Unrecognized or invalid audio signature', {
      retryable: true,
    });
  }

  return {
    format,
    mimeType: mimeTypeForAudioFormat(format),
    fileSize: bytes.length,
  };
}
