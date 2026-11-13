import { GoogleGenAI, Modality } from '@google/genai';
import { env } from '../../../config/env.js';
import { TtsProviderError } from '../errors/tts-provider.error.js';
import type { TtsProvider } from '../interfaces/tts-provider.interface.js';
import { parseTtsGenerateRequest } from '../schemas/tts-request.schema.js';
import type {
  TtsGenerateRequest,
  TtsGenerateResult,
  TtsProviderInfo,
} from '../types/tts.types.js';
import { withTtsTimeout } from '../utils/timeout.js';

/**
 * Gemini TTS via official @google/genai generateContent + AUDIO modality.
 * Verified against SDK typings (SpeechConfig / prebuiltVoiceConfig / Modality.AUDIO).
 * Default model: gemini-2.5-flash-preview-tts (present in SDK Model union).
 *
 * Newer gemini-3.8-*-tts Interactions API may require a newer @google/genai;
 * this provider sticks to the generateContent path supported by the installed SDK.
 */
function wrapPcmAsWav(pcm: Buffer, sampleRate = 24_000): Buffer {
  const dataSize = pcm.length;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);
  pcm.copy(buffer, 44);
  return buffer;
}

function normalizeError(error: unknown, provider: string): TtsProviderError {
  if (error instanceof TtsProviderError) return error;
  const message = error instanceof Error ? error.message : String(error);
  const lower = message.toLowerCase();
  if (lower.includes('api key') || lower.includes('401') || lower.includes('403')) {
    return new TtsProviderError('AUTH', message, { retryable: false, provider, cause: error });
  }
  if (lower.includes('429') || lower.includes('rate') || lower.includes('quota')) {
    return new TtsProviderError('RATE_LIMIT', message, { retryable: true, provider, cause: error });
  }
  return new TtsProviderError('PROVIDER_UNAVAILABLE', message, {
    retryable: true,
    provider,
    cause: error,
  });
}

export class GeminiTtsProvider implements TtsProvider {
  readonly id = 'gemini' as const;
  readonly model: string;
  private readonly client: GoogleGenAI;
  private readonly timeoutMs: number;

  constructor(options?: { apiKey?: string; model?: string; timeoutMs?: number }) {
    const apiKey = options?.apiKey ?? env.TTS_API_KEY;
    if (!apiKey) {
      throw new TtsProviderError('CONFIG', 'TTS_API_KEY is required for gemini TTS provider', {
        retryable: false,
        provider: 'gemini',
      });
    }
    this.model = options?.model ?? (env.TTS_MODEL || 'gemini-2.5-flash-preview-tts');
    if (this.model.startsWith('tts-') || this.model.startsWith('gpt-')) {
      throw new TtsProviderError(
        'CONFIG',
        `Model "${this.model}" is incompatible with gemini TTS provider`,
        { retryable: false, provider: 'gemini' },
      );
    }
    this.timeoutMs = options?.timeoutMs ?? env.TTS_TIMEOUT_MS;
    this.client = new GoogleGenAI({ apiKey });
  }

  getInfo(): TtsProviderInfo {
    return {
      id: this.id,
      label: 'Google Gemini TTS',
      configured: Boolean(env.TTS_API_KEY),
      requiresApiKey: true,
      defaultModel: this.model,
      maxInputChars: env.TTS_MAX_TEXT_LENGTH,
    };
  }

  async synthesize(request: TtsGenerateRequest): Promise<TtsGenerateResult> {
    const started = Date.now();
    const parsed = parseTtsGenerateRequest(request);
    const voice = parsed.voice ?? (env.TTS_DEFAULT_VOICE || 'Kore');
    const model = parsed.model ?? this.model;
    const prompt = parsed.style
      ? `${parsed.text}\n\nSpeaking style: ${parsed.style}`
      : parsed.text;

    try {
      const response = await withTtsTimeout(
        this.client.models.generateContent({
          model,
          contents: prompt,
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: voice },
              },
              ...(parsed.language ? { languageCode: parsed.language } : {}),
            },
          },
        }),
        parsed.timeoutMs ?? this.timeoutMs,
        this.id,
      );

      const part = response.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
      const raw = part?.inlineData?.data;
      const mime = part?.inlineData?.mimeType ?? 'audio/L16';
      if (!raw) {
        throw new TtsProviderError('INVALID_RESPONSE', 'Gemini TTS response missing audio data', {
          retryable: true,
          provider: this.id,
        });
      }

      const rawBytes = Buffer.from(raw, 'base64');
      let format: 'wav' | 'pcm' = 'pcm';
      let mimeType = mime;
      let bytes: Buffer;
      if (mime.includes('wav') || rawBytes.subarray(0, 4).toString('ascii') === 'RIFF') {
        format = 'wav';
        mimeType = 'audio/wav';
        bytes = rawBytes;
      } else {
        // PCM payloads are wrapped as WAV for consistent validation/storage.
        bytes = Buffer.from(wrapPcmAsWav(rawBytes, parsed.sampleRate ?? 24_000));
        format = 'wav';
        mimeType = 'audio/wav';
      }

      return {
        bytes,
        mimeType,
        format,
        provider: this.id,
        model,
        voice,
        language: parsed.language ?? env.TTS_DEFAULT_LANGUAGE,
        durationMs: Date.now() - started,
        finishedAt: new Date().toISOString(),
        usage: {
          characters: parsed.text.length,
          inputTokens: response.usageMetadata?.promptTokenCount ?? null,
          outputTokens: response.usageMetadata?.candidatesTokenCount ?? null,
          totalTokens: response.usageMetadata?.totalTokenCount ?? null,
        },
        isMockFixture: false,
        estimatedDurationSeconds: null,
      };
    } catch (error) {
      throw normalizeError(error, this.id);
    }
  }
}
