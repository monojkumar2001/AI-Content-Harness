import { GoogleGenerativeAI } from '@google/generative-ai';
import { env } from '../../../config/env.js';
import { AiProviderError } from '../errors/ai-provider.error.js';
import type { AiProvider } from '../interfaces/ai-provider.interface.js';
import type {
  AiProviderInfo,
  AiTextRequest,
  AiTextResult,
} from '../types/ai.types.js';
import { BaseAiProvider, withTimeout } from './base.provider.js';

const GEMINI_MODELS = new Set([
  'gemini-2.0-flash',
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-2.5-flash',
]);

export class GeminiProvider extends BaseAiProvider implements AiProvider {
  readonly id = 'gemini' as const;
  readonly model: string;
  private readonly client: GoogleGenerativeAI;
  private readonly timeoutMs: number;

  constructor(options?: { apiKey?: string; model?: string; timeoutMs?: number }) {
    super();
    const apiKey = options?.apiKey ?? env.AI_API_KEY;
    if (!apiKey) {
      throw new AiProviderError('CONFIG', 'AI_API_KEY is required for gemini provider', {
        retryable: false,
        provider: 'gemini',
      });
    }
    this.model = options?.model ?? env.AI_MODEL ?? 'gemini-2.0-flash';
    if (env.AI_MODEL && !GEMINI_MODELS.has(this.model) && !this.model.startsWith('gemini-')) {
      throw new AiProviderError(
        'CONFIG',
        `Model "${this.model}" is not a supported Gemini model`,
        { retryable: false, provider: 'gemini' },
      );
    }
    this.timeoutMs = options?.timeoutMs ?? env.AI_TIMEOUT_MS;
    this.client = new GoogleGenerativeAI(apiKey);
  }

  getInfo(): AiProviderInfo {
    return {
      id: this.id,
      label: 'Google Gemini',
      configured: Boolean(env.AI_API_KEY),
      requiresApiKey: true,
      defaultModel: this.model,
    };
  }

  async generateText(request: AiTextRequest): Promise<AiTextResult> {
    const started = Date.now();
    try {
      const model = this.client.getGenerativeModel({
        model: this.model,
        ...(request.systemInstruction
          ? { systemInstruction: request.systemInstruction }
          : {}),
        generationConfig: {
          temperature: request.temperature ?? env.AI_TEMPERATURE,
          maxOutputTokens: request.maxOutputTokens ?? 2048,
        },
      });

      const result = await withTimeout(
        model.generateContent(request.prompt),
        request.timeoutMs ?? this.timeoutMs,
        this.id,
      );

      const text = result.response.text()?.trim() ?? '';
      if (!text) {
        throw new AiProviderError('INVALID_RESPONSE', 'Gemini returned empty content', {
          retryable: true,
          provider: this.id,
        });
      }

      const usageMeta = result.response.usageMetadata;
      return {
        provider: this.id,
        model: this.model,
        text,
        usage: {
          inputTokens: usageMeta?.promptTokenCount ?? null,
          outputTokens: usageMeta?.candidatesTokenCount ?? null,
          totalTokens: usageMeta?.totalTokenCount ?? null,
        },
        durationMs: Date.now() - started,
        finishedAt: new Date().toISOString(),
      };
    } catch (error) {
      throw this.normalizeError(error);
    }
  }

  private normalizeError(error: unknown): AiProviderError {
    if (error instanceof AiProviderError) {
      return error;
    }
    const message = error instanceof Error ? error.message : String(error);
    if (/api key|permission|unauthenticated|401|403/i.test(message)) {
      return new AiProviderError('AUTH', 'Gemini authentication failed', {
        retryable: false,
        provider: this.id,
      });
    }
    if (/429|rate limit|quota/i.test(message)) {
      return new AiProviderError('RATE_LIMIT', 'Gemini rate limit exceeded', {
        retryable: true,
        provider: this.id,
      });
    }
    if (/timeout/i.test(message)) {
      return new AiProviderError('TIMEOUT', message, { retryable: true, provider: this.id });
    }
    if (/fetch failed|network|ECONNRESET|ENOTFOUND/i.test(message)) {
      return new AiProviderError('NETWORK', message, { retryable: true, provider: this.id });
    }
    return new AiProviderError('PROVIDER_UNAVAILABLE', message, {
      retryable: true,
      provider: this.id,
      cause: error,
    });
  }
}
