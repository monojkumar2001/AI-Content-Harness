import OpenAI from 'openai';
import { env } from '../../../config/env.js';
import { AiProviderError } from '../errors/ai-provider.error.js';
import type { AiProvider } from '../interfaces/ai-provider.interface.js';
import type {
  AiProviderInfo,
  AiTextRequest,
  AiTextResult,
} from '../types/ai.types.js';
import { BaseAiProvider, withTimeout } from './base.provider.js';

const OPENAI_MODELS = new Set([
  'gpt-4o-mini',
  'gpt-4o',
  'gpt-4.1-mini',
  'gpt-4.1',
  'o4-mini',
]);

export class OpenAiProvider extends BaseAiProvider implements AiProvider {
  readonly id = 'openai' as const;
  readonly model: string;
  private readonly client: OpenAI;
  private readonly timeoutMs: number;

  constructor(options?: { apiKey?: string; model?: string; timeoutMs?: number }) {
    super();
    const apiKey = options?.apiKey ?? env.AI_API_KEY;
    if (!apiKey) {
      throw new AiProviderError('CONFIG', 'AI_API_KEY is required for openai provider', {
        retryable: false,
        provider: 'openai',
      });
    }
    this.model = options?.model ?? env.AI_MODEL ?? 'gpt-4o-mini';
    if (env.AI_MODEL && !OPENAI_MODELS.has(this.model) && !this.model.startsWith('gpt-')) {
      throw new AiProviderError(
        'CONFIG',
        `Model "${this.model}" is not a supported OpenAI chat model`,
        { retryable: false, provider: 'openai' },
      );
    }
    this.timeoutMs = options?.timeoutMs ?? env.AI_TIMEOUT_MS;
    this.client = new OpenAI({ apiKey });
  }

  getInfo(): AiProviderInfo {
    return {
      id: this.id,
      label: 'OpenAI',
      configured: Boolean(env.AI_API_KEY),
      requiresApiKey: true,
      defaultModel: this.model,
    };
  }

  async generateText(request: AiTextRequest): Promise<AiTextResult> {
    const started = Date.now();
    try {
      const completion = await withTimeout(
        this.client.chat.completions.create({
          model: this.model,
          temperature: request.temperature ?? env.AI_TEMPERATURE,
          max_tokens: request.maxOutputTokens ?? 2048,
          messages: [
            ...(request.systemInstruction
              ? [{ role: 'system' as const, content: request.systemInstruction }]
              : []),
            { role: 'user' as const, content: request.prompt },
          ],
        }),
        request.timeoutMs ?? this.timeoutMs,
        this.id,
      );

      const text = completion.choices[0]?.message?.content?.trim() ?? '';
      if (!text) {
        throw new AiProviderError('INVALID_RESPONSE', 'OpenAI returned empty content', {
          retryable: true,
          provider: this.id,
        });
      }

      return {
        provider: this.id,
        model: completion.model || this.model,
        text,
        usage: {
          inputTokens: completion.usage?.prompt_tokens ?? null,
          outputTokens: completion.usage?.completion_tokens ?? null,
          totalTokens: completion.usage?.total_tokens ?? null,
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
    const anyErr = error as { status?: number; code?: string; message?: string };
    const message = anyErr.message ?? 'OpenAI request failed';
    if (anyErr.status === 401 || anyErr.status === 403) {
      return new AiProviderError('AUTH', 'OpenAI authentication failed', {
        retryable: false,
        provider: this.id,
      });
    }
    if (anyErr.status === 429) {
      return new AiProviderError('RATE_LIMIT', 'OpenAI rate limit exceeded', {
        retryable: true,
        provider: this.id,
      });
    }
    if (anyErr.code === 'ETIMEDOUT' || /timeout/i.test(message)) {
      return new AiProviderError('TIMEOUT', message, { retryable: true, provider: this.id });
    }
    if (anyErr.code === 'ENOTFOUND' || anyErr.code === 'ECONNRESET') {
      return new AiProviderError('NETWORK', message, { retryable: true, provider: this.id });
    }
    return new AiProviderError('PROVIDER_UNAVAILABLE', message, {
      retryable: true,
      provider: this.id,
      cause: error,
    });
  }
}
