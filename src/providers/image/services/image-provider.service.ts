import { env } from '../../../config/env.js';
import { logger } from '../../../utils/logger.js';
import { ImageProviderError, isRetryableImageError } from '../errors/image-provider.error.js';
import type { ImageProvider } from '../interfaces/image-provider.interface.js';
import { GeminiImageProvider } from '../providers/gemini-image.provider.js';
import { MockImageProvider } from '../providers/mock-image.provider.js';
import { OpenAiImageProvider } from '../providers/openai-image.provider.js';
import { parseImageGenerateRequest } from '../schemas/image-request.schema.js';
import type {
  ImageGenerateRequest,
  ImageGenerateResult,
  ImageProviderInfo,
  ImageProviderName,
} from '../types/image.types.js';
import { validateImageBytes } from '../validation/image-file.js';

const recentRequestIds = new Map<string, ImageGenerateResult>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class ImageProviderService {
  private provider: ImageProvider | null = null;

  getSelectedProviderName(): ImageProviderName {
    return env.IMAGE_PROVIDER;
  }

  listProviders(): ImageProviderInfo[] {
    return [
      {
        id: 'mock',
        label: 'Mock Image Provider',
        configured: true,
        requiresApiKey: false,
        defaultModel: 'mock-image-v1',
      },
      {
        id: 'gemini',
        label: 'Google Imagen / Gemini Images',
        configured: Boolean(env.IMAGE_API_KEY),
        requiresApiKey: true,
        defaultModel:
          env.IMAGE_PROVIDER === 'gemini' ? env.IMAGE_MODEL : 'imagen-4.0-generate-001',
      },
      {
        id: 'openai',
        label: 'OpenAI Images',
        configured: Boolean(env.IMAGE_API_KEY),
        requiresApiKey: true,
        defaultModel: env.IMAGE_PROVIDER === 'openai' ? env.IMAGE_MODEL : 'gpt-image-2',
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
      timeoutMs: env.IMAGE_TIMEOUT_MS,
      maxRetries: env.IMAGE_MAX_RETRIES,
      defaultFormat: env.IMAGE_DEFAULT_FORMAT,
      defaultQuality: env.IMAGE_DEFAULT_QUALITY,
      maxFileBytes: env.IMAGE_MAX_FILE_BYTES,
    };
  }

  getProvider(): ImageProvider {
    if (this.provider) {
      return this.provider;
    }
    this.provider = this.createProvider(env.IMAGE_PROVIDER);
    return this.provider;
  }

  /** Test helper — reset singleton provider instance and request cache. */
  resetProviderForTests(): void {
    this.provider = null;
    recentRequestIds.clear();
  }

  /** Test helper — inject a provider instance. */
  setProviderForTests(provider: ImageProvider): void {
    this.provider = provider;
    recentRequestIds.clear();
  }

  createProvider(name: ImageProviderName): ImageProvider {
    if (name === 'mock') {
      return new MockImageProvider(env.IMAGE_MODEL || 'mock-image-v1');
    }
    if (name === 'openai') {
      return new OpenAiImageProvider();
    }
    if (name === 'gemini') {
      return new GeminiImageProvider();
    }
    throw new ImageProviderError('CONFIG', `Unsupported image provider: ${String(name)}`, {
      retryable: false,
    });
  }

  async generateImage(request: ImageGenerateRequest): Promise<ImageGenerateResult> {
    const parsed = parseImageGenerateRequest(request);
    if (parsed.requestId && recentRequestIds.has(parsed.requestId)) {
      return recentRequestIds.get(parsed.requestId)!;
    }

    const result = await this.withRetries(() =>
      this.getProvider().generateImage({
        ...parsed,
        outputFormat: parsed.outputFormat ?? env.IMAGE_DEFAULT_FORMAT,
        quality: parsed.quality ?? env.IMAGE_DEFAULT_QUALITY,
      }),
    );

    validateImageBytes(result.bytes, {
      maxBytes: env.IMAGE_MAX_FILE_BYTES,
      expectedFormat: result.format,
    });

    logger.info(
      {
        provider: result.provider,
        model: result.model,
        durationMs: result.durationMs,
        width: result.width,
        height: result.height,
        format: result.format,
        usage: result.usage,
        requestId: parsed.requestId ?? null,
        bytes: result.bytes.length,
      },
      'Image generation completed',
    );

    if (parsed.requestId) {
      recentRequestIds.set(parsed.requestId, result);
    }
    return result;
  }

  private async withRetries<T>(fn: () => Promise<T>): Promise<T> {
    let attempt = 0;
    let lastError: unknown;
    const maxAttempts = Math.max(1, env.IMAGE_MAX_RETRIES);

    while (attempt < maxAttempts) {
      attempt += 1;
      try {
        return await fn();
      } catch (error) {
        lastError = error;
        if (!isRetryableImageError(error) || attempt >= maxAttempts) {
          throw error;
        }
        const delay = Math.min(500 * 2 ** (attempt - 1), 4000);
        logger.warn(
          {
            attempt,
            maxAttempts,
            code: error instanceof ImageProviderError ? error.code : 'UNKNOWN',
          },
          'Retrying image provider call',
        );
        await sleep(delay);
      }
    }

    throw lastError;
  }
}

export const imageProviderService = new ImageProviderService();
