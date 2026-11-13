import { env } from '../../../config/env.js';
import { logger } from '../../../utils/logger.js';
import { TtsProviderError, isRetryableTtsError } from '../errors/tts-provider.error.js';
import type { TtsProvider } from '../interfaces/tts-provider.interface.js';
import { GeminiTtsProvider } from '../providers/gemini-tts.provider.js';
import { MockTtsProvider } from '../providers/mock-tts.provider.js';
import { OpenAiTtsProvider } from '../providers/openai-tts.provider.js';
import {
  parseTtsGenerateRequest,
  splitTextForTts,
} from '../schemas/tts-request.schema.js';
import type {
  TtsGenerateRequest,
  TtsGenerateResult,
  TtsProviderInfo,
  TtsProviderName,
} from '../types/tts.types.js';
import { sleep } from '../utils/timeout.js';
import { validateAudioBytes } from '../validation/audio-file.js';

const recentRequestIds = new Map<string, TtsGenerateResult>();

export class TtsProviderService {
  private provider: TtsProvider | null = null;

  getSelectedProviderName(): TtsProviderName {
    return env.TTS_PROVIDER;
  }

  listProviders(): TtsProviderInfo[] {
    return [
      {
        id: 'mock',
        label: 'Mock TTS Provider',
        configured: true,
        requiresApiKey: false,
        defaultModel: 'mock-tts-v1',
        maxInputChars: 50_000,
      },
      {
        id: 'openai',
        label: 'OpenAI Text-to-Speech',
        configured: Boolean(env.TTS_API_KEY),
        requiresApiKey: true,
        defaultModel: env.TTS_PROVIDER === 'openai' ? env.TTS_MODEL : 'gpt-4o-mini-tts',
        maxInputChars: 4096,
      },
      {
        id: 'gemini',
        label: 'Google Gemini TTS',
        configured: Boolean(env.TTS_API_KEY),
        requiresApiKey: true,
        defaultModel:
          env.TTS_PROVIDER === 'gemini' ? env.TTS_MODEL : 'gemini-2.5-flash-preview-tts',
        maxInputChars: env.TTS_MAX_TEXT_LENGTH,
      },
    ];
  }

  getStatus() {
    const selected = this.getProvider();
    return {
      provider: selected.id,
      model: selected.model,
      configured: selected.getInfo().configured,
      requiresApiKey: selected.getInfo().requiresApiKey,
      timeoutMs: env.TTS_TIMEOUT_MS,
      maxRetries: env.TTS_MAX_RETRIES,
      defaultLanguage: env.TTS_DEFAULT_LANGUAGE,
      defaultFormat: env.TTS_DEFAULT_FORMAT,
      defaultVoice: env.TTS_DEFAULT_VOICE,
      maxTextLength: env.TTS_MAX_TEXT_LENGTH,
      maxAudioFileBytes: env.TTS_MAX_AUDIO_FILE_BYTES,
    };
  }

  getProvider(): TtsProvider {
    if (this.provider) return this.provider;
    this.provider = this.createProvider(env.TTS_PROVIDER);
    return this.provider;
  }

  resetProviderForTests(): void {
    this.provider = null;
    recentRequestIds.clear();
  }

  setProviderForTests(provider: TtsProvider): void {
    this.provider = provider;
    recentRequestIds.clear();
  }

  createProvider(name: TtsProviderName): TtsProvider {
    if (name === 'mock') return new MockTtsProvider(env.TTS_MODEL || 'mock-tts-v1');
    if (name === 'openai') return new OpenAiTtsProvider();
    if (name === 'gemini') return new GeminiTtsProvider();
    throw new TtsProviderError('CONFIG', `Unsupported TTS provider: ${String(name)}`, {
      retryable: false,
    });
  }

  splitText(text: string, maxChars?: number) {
    return splitTextForTts(text, maxChars ?? this.getProvider().getInfo().maxInputChars);
  }

  async synthesize(request: TtsGenerateRequest): Promise<TtsGenerateResult> {
    const parsed = parseTtsGenerateRequest(request);
    if (parsed.requestId && recentRequestIds.has(parsed.requestId)) {
      return recentRequestIds.get(parsed.requestId)!;
    }

    const provider = this.getProvider();
    const maxChars = provider.getInfo().maxInputChars;
    if (parsed.text.length > maxChars) {
      throw new TtsProviderError(
        'INVALID_TEXT',
        `Text length ${parsed.text.length} exceeds provider limit ${maxChars}; split before synthesize`,
        { retryable: false, provider: provider.id },
      );
    }

    const result = await this.withRetries(() =>
      provider.synthesize({
        ...parsed,
        language: parsed.language ?? env.TTS_DEFAULT_LANGUAGE,
        speed: parsed.speed ?? env.TTS_DEFAULT_SPEED,
        outputFormat: parsed.outputFormat ?? env.TTS_DEFAULT_FORMAT,
        voice: parsed.voice ?? env.TTS_DEFAULT_VOICE,
        timeoutMs: parsed.timeoutMs ?? env.TTS_TIMEOUT_MS,
      }),
    );

    validateAudioBytes(result.bytes, {
      maxBytes: env.TTS_MAX_AUDIO_FILE_BYTES,
      allowPcmMock: result.isMockFixture,
    });

    logger.info(
      {
        provider: result.provider,
        model: result.model,
        voice: result.voice,
        durationMs: result.durationMs,
        format: result.format,
        isMockFixture: result.isMockFixture,
        characters: result.usage.characters,
        requestId: parsed.requestId ?? null,
        bytes: result.bytes.length,
      },
      'TTS synthesis completed',
    );

    if (parsed.requestId) {
      recentRequestIds.set(parsed.requestId, result);
    }
    return result;
  }

  private async withRetries<T>(fn: () => Promise<T>): Promise<T> {
    let attempt = 0;
    let lastError: unknown;
    const maxAttempts = Math.max(1, env.TTS_MAX_RETRIES);
    while (attempt < maxAttempts) {
      attempt += 1;
      try {
        return await fn();
      } catch (error) {
        lastError = error;
        if (!isRetryableTtsError(error) || attempt >= maxAttempts) throw error;
        logger.warn(
          {
            attempt,
            maxAttempts,
            code: error instanceof TtsProviderError ? error.code : 'UNKNOWN',
          },
          'Retrying TTS provider call',
        );
        await sleep(Math.min(500 * 2 ** (attempt - 1), 4000));
      }
    }
    throw lastError;
  }
}

export const ttsProviderService = new TtsProviderService();
