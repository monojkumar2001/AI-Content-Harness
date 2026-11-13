import { env } from '../../../config/env.js';
import { logger } from '../../../utils/logger.js';
import { AiProviderError, isRetryableAiError } from '../errors/ai-provider.error.js';
import type { AiProvider } from '../interfaces/ai-provider.interface.js';
import { GeminiProvider } from '../providers/gemini.provider.js';
import { MockAiProvider } from '../providers/mock.provider.js';
import { OpenAiProvider } from '../providers/openai.provider.js';
import type {
  AiProviderInfo,
  AiProviderName,
  AiStructuredRequest,
  AiStructuredResult,
  AiTextRequest,
  AiTextResult,
} from '../types/ai.types.js';

const recentRequestIds = new Map<string, AiTextResult | AiStructuredResult<unknown>>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class AiProviderService {
  private provider: AiProvider | null = null;

  getSelectedProviderName(): AiProviderName {
    return env.AI_PROVIDER;
  }

  listProviders(): AiProviderInfo[] {
    return [
      {
        id: 'mock',
        label: 'Mock AI Provider',
        configured: true,
        requiresApiKey: false,
        defaultModel: 'mock-content-v1',
      },
      {
        id: 'gemini',
        label: 'Google Gemini',
        configured: Boolean(env.AI_API_KEY),
        requiresApiKey: true,
        defaultModel: env.AI_PROVIDER === 'gemini' ? env.AI_MODEL : 'gemini-2.0-flash',
      },
      {
        id: 'openai',
        label: 'OpenAI',
        configured: Boolean(env.AI_API_KEY),
        requiresApiKey: true,
        defaultModel: env.AI_PROVIDER === 'openai' ? env.AI_MODEL : 'gpt-4o-mini',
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
      timeoutMs: env.AI_TIMEOUT_MS,
      maxRetries: env.AI_MAX_RETRIES,
      temperature: env.AI_TEMPERATURE,
    };
  }

  getProvider(): AiProvider {
    if (this.provider) {
      return this.provider;
    }
    this.provider = this.createProvider(env.AI_PROVIDER);
    return this.provider;
  }

  /** Test helper — reset singleton provider instance. */
  resetProviderForTests(): void {
    this.provider = null;
    recentRequestIds.clear();
  }

  createProvider(name: AiProviderName): AiProvider {
    if (name === 'mock') {
      return new MockAiProvider(env.AI_MODEL || 'mock-content-v1');
    }
    if (name === 'openai') {
      return new OpenAiProvider();
    }
    if (name === 'gemini') {
      return new GeminiProvider();
    }
    throw new AiProviderError('CONFIG', `Unsupported AI provider: ${String(name)}`, {
      retryable: false,
    });
  }

  async generateText(request: AiTextRequest): Promise<AiTextResult> {
    if (request.requestId && recentRequestIds.has(request.requestId)) {
      return recentRequestIds.get(request.requestId) as AiTextResult;
    }

    const result = await this.withRetries(() => this.getProvider().generateText(request));
    logger.info(
      {
        provider: result.provider,
        model: result.model,
        durationMs: result.durationMs,
        usage: result.usage,
        requestId: request.requestId ?? null,
      },
      'AI text generation completed',
    );
    if (request.requestId) {
      recentRequestIds.set(request.requestId, result);
    }
    return result;
  }

  async generateStructuredOutput<T>(
    request: AiStructuredRequest<T>,
  ): Promise<AiStructuredResult<T>> {
    if (request.requestId && recentRequestIds.has(request.requestId)) {
      return recentRequestIds.get(request.requestId) as AiStructuredResult<T>;
    }

    const result = await this.withRetries(() =>
      this.getProvider().generateStructuredOutput(request),
    );
    logger.info(
      {
        provider: result.provider,
        model: result.model,
        schemaName: request.schemaName,
        durationMs: result.durationMs,
        usage: result.usage,
        validationStatus: result.validationStatus,
        attempts: result.attempts,
        requestId: request.requestId ?? null,
      },
      'AI structured generation completed',
    );
    if (request.requestId) {
      recentRequestIds.set(request.requestId, result as AiStructuredResult<unknown>);
    }
    return result;
  }

  private async withRetries<T>(fn: () => Promise<T>): Promise<T> {
    let attempt = 0;
    let lastError: unknown;
    const maxAttempts = Math.max(1, env.AI_MAX_RETRIES);

    while (attempt < maxAttempts) {
      attempt += 1;
      try {
        return await fn();
      } catch (error) {
        lastError = error;
        if (!isRetryableAiError(error) || attempt >= maxAttempts) {
          throw error;
        }
        const delay = Math.min(250 * 2 ** (attempt - 1), 2000);
        logger.warn(
          {
            attempt,
            maxAttempts,
            code: error instanceof AiProviderError ? error.code : 'UNKNOWN',
          },
          'Retrying AI provider call',
        );
        await sleep(delay);
      }
    }

    throw lastError;
  }
}

export const aiProviderService = new AiProviderService();
