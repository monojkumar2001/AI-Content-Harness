import { TtsProviderError } from '../errors/tts-provider.error.js';
import type { TtsProvider } from '../interfaces/tts-provider.interface.js';
import { parseTtsGenerateRequest } from '../schemas/tts-request.schema.js';
import type {
  TtsGenerateRequest,
  TtsGenerateResult,
  TtsProviderInfo,
} from '../types/tts.types.js';

/**
 * Minimal WAV (RIFF/WAVE) fixture — silence, not real speech.
 * Clearly marked via isMockFixture in results/metadata.
 */
export function buildMockWavFixture(durationSeconds = 0.1, sampleRate = 8000): Buffer {
  const numSamples = Math.max(1, Math.floor(durationSeconds * sampleRate));
  const dataSize = numSamples * 2; // 16-bit mono
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);
  // silence samples remain zero
  return buffer;
}

export const MOCK_TTS_WAV = buildMockWavFixture();

export class MockTtsProvider implements TtsProvider {
  readonly id = 'mock' as const;
  readonly model: string;

  constructor(model = 'mock-tts-v1') {
    this.model = model;
  }

  getInfo(): TtsProviderInfo {
    return {
      id: this.id,
      label: 'Mock TTS Provider',
      configured: true,
      requiresApiKey: false,
      defaultModel: this.model,
      maxInputChars: 50_000,
    };
  }

  async synthesize(request: TtsGenerateRequest): Promise<TtsGenerateResult> {
    const started = Date.now();
    const parsed = parseTtsGenerateRequest(request);
    const text = parsed.text;

    if (text.includes('__FORCE_TIMEOUT__')) {
      throw new TtsProviderError('TIMEOUT', 'Forced mock TTS timeout', {
        retryable: true,
        provider: this.id,
      });
    }
    if (text.includes('__FORCE_RATE_LIMIT__')) {
      throw new TtsProviderError('RATE_LIMIT', 'Forced mock TTS rate limit', {
        retryable: true,
        provider: this.id,
      });
    }
    if (text.includes('__FORCE_AUTH__')) {
      throw new TtsProviderError('AUTH', 'Forced mock TTS auth failure', {
        retryable: false,
        provider: this.id,
      });
    }
    if (text.includes('__FORCE_INVALID_AUDIO__')) {
      return {
        bytes: Buffer.from('not-audio'),
        mimeType: 'audio/wav',
        format: 'wav',
        provider: this.id,
        model: this.model,
        voice: parsed.voice ?? 'mock-voice',
        language: parsed.language ?? 'en-US',
        durationMs: Date.now() - started,
        finishedAt: new Date().toISOString(),
        usage: { characters: text.length, inputTokens: null, outputTokens: null, totalTokens: null },
        isMockFixture: true,
        estimatedDurationSeconds: null,
      };
    }

    await new Promise((resolve) => setTimeout(resolve, 1));
    const estimated = Math.max(0.5, text.split(/\s+/).length / 2.5);
    const bytes = buildMockWavFixture(Math.min(2, estimated / 10), 8000);

    return {
      bytes,
      mimeType: 'audio/wav',
      format: 'wav',
      provider: this.id,
      model: this.model,
      voice: parsed.voice ?? 'mock-voice',
      language: parsed.language ?? 'en-US',
      durationMs: Date.now() - started,
      finishedAt: new Date().toISOString(),
      usage: {
        characters: text.length,
        inputTokens: Math.ceil(text.length / 4),
        outputTokens: Math.ceil(estimated * 10),
        totalTokens: Math.ceil(text.length / 4) + Math.ceil(estimated * 10),
      },
      isMockFixture: true,
      estimatedDurationSeconds: estimated,
    };
  }
}
