import OpenAI from 'openai';
import { env } from '../../../config/env.js';
import { TtsProviderError } from '../errors/tts-provider.error.js';
import type { TtsProvider } from '../interfaces/tts-provider.interface.js';
import { parseTtsGenerateRequest } from '../schemas/tts-request.schema.js';
import type {
  TtsAudioFormat,
  TtsGenerateRequest,
  TtsGenerateResult,
  TtsProviderInfo,
} from '../types/tts.types.js';
import { withTtsTimeout } from '../utils/timeout.js';

const OPENAI_MAX_CHARS = 4096;

function mapFormat(format: TtsAudioFormat | undefined): 'mp3' | 'opus' | 'aac' | 'flac' | 'wav' | 'pcm' {
  if (format === 'opus' || format === 'aac' || format === 'flac' || format === 'wav' || format === 'pcm') {
    return format;
  }
  return 'mp3';
}

function normalizeError(error: unknown, provider: string): TtsProviderError {
  if (error instanceof TtsProviderError) return error;
  const err = error as { status?: number; code?: string; message?: string };
  const message = err.message ?? 'OpenAI TTS failed';
  if (err.status === 401 || err.status === 403) {
    return new TtsProviderError('AUTH', message, { retryable: false, provider, cause: error });
  }
  if (err.status === 429) {
    return new TtsProviderError('RATE_LIMIT', message, { retryable: true, provider, cause: error });
  }
  return new TtsProviderError('PROVIDER_UNAVAILABLE', message, {
    retryable: true,
    provider,
    cause: error,
  });
}

export class OpenAiTtsProvider implements TtsProvider {
  readonly id = 'openai' as const;
  readonly model: string;
  private readonly client: OpenAI;
  private readonly timeoutMs: number;

  constructor(options?: { apiKey?: string; model?: string; timeoutMs?: number }) {
    const apiKey = options?.apiKey ?? env.TTS_API_KEY;
    if (!apiKey) {
      throw new TtsProviderError('CONFIG', 'TTS_API_KEY is required for openai TTS provider', {
        retryable: false,
        provider: 'openai',
      });
    }
    this.model = options?.model ?? (env.TTS_MODEL || 'gpt-4o-mini-tts');
    if (this.model.startsWith('gemini-')) {
      throw new TtsProviderError(
        'CONFIG',
        `Model "${this.model}" is incompatible with openai TTS provider`,
        { retryable: false, provider: 'openai' },
      );
    }
    this.timeoutMs = options?.timeoutMs ?? env.TTS_TIMEOUT_MS;
    this.client = new OpenAI({ apiKey });
  }

  getInfo(): TtsProviderInfo {
    return {
      id: this.id,
      label: 'OpenAI Text-to-Speech',
      configured: Boolean(env.TTS_API_KEY),
      requiresApiKey: true,
      defaultModel: this.model,
      maxInputChars: OPENAI_MAX_CHARS,
    };
  }

  async synthesize(request: TtsGenerateRequest): Promise<TtsGenerateResult> {
    const started = Date.now();
    const parsed = parseTtsGenerateRequest(request);
    if (parsed.text.length > OPENAI_MAX_CHARS) {
      throw new TtsProviderError(
        'INVALID_TEXT',
        `OpenAI TTS input exceeds ${OPENAI_MAX_CHARS} characters; segment before calling provider`,
        { retryable: false, provider: this.id },
      );
    }

    const format = mapFormat(parsed.outputFormat ?? env.TTS_DEFAULT_FORMAT);
    const voice = parsed.voice ?? (env.TTS_DEFAULT_VOICE || 'alloy');
    const model = parsed.model ?? this.model;

    try {
      const response = await withTtsTimeout(
        this.client.audio.speech.create({
          model,
          voice: voice as 'alloy',
          input: parsed.text,
          response_format: format,
          speed: parsed.speed ?? env.TTS_DEFAULT_SPEED,
          ...(parsed.style && !model.startsWith('tts-1')
            ? { instructions: parsed.style }
            : {}),
        }),
        parsed.timeoutMs ?? this.timeoutMs,
        this.id,
      );

      const bytes = Buffer.from(await response.arrayBuffer());
      if (!bytes.length) {
        throw new TtsProviderError('INVALID_RESPONSE', 'OpenAI TTS returned empty audio', {
          retryable: true,
          provider: this.id,
        });
      }

      return {
        bytes,
        mimeType:
          format === 'wav'
            ? 'audio/wav'
            : format === 'opus'
              ? 'audio/opus'
              : format === 'aac'
                ? 'audio/aac'
                : format === 'flac'
                  ? 'audio/flac'
                  : format === 'pcm'
                    ? 'audio/L16'
                    : 'audio/mpeg',
        format,
        provider: this.id,
        model,
        voice,
        language: parsed.language ?? env.TTS_DEFAULT_LANGUAGE,
        durationMs: Date.now() - started,
        finishedAt: new Date().toISOString(),
        usage: {
          characters: parsed.text.length,
          inputTokens: null,
          outputTokens: null,
          totalTokens: null,
        },
        isMockFixture: false,
        estimatedDurationSeconds: null,
      };
    } catch (error) {
      throw normalizeError(error, this.id);
    }
  }
}
