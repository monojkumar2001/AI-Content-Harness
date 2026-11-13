import { GoogleGenAI } from '@google/genai';
import { env } from '../../../config/env.js';
import { ImageProviderError } from '../errors/image-provider.error.js';
import type { ImageProvider } from '../interfaces/image-provider.interface.js';
import {
  parseImageGenerateRequest,
  resolveImageDimensions,
} from '../schemas/image-request.schema.js';
import type {
  ImageAspectRatio,
  ImageFormat,
  ImageGenerateRequest,
  ImageGenerateResult,
  ImageProviderInfo,
} from '../types/image.types.js';
import { withImageTimeout } from '../utils/timeout.js';

function mapGeminiAspectRatio(ratio: ImageAspectRatio): string {
  return ratio;
}

function mapMimeType(format: ImageFormat): string {
  if (format === 'jpeg') return 'image/jpeg';
  if (format === 'webp') return 'image/webp';
  return 'image/png';
}

function normalizeGeminiError(error: unknown, provider: string): ImageProviderError {
  if (error instanceof ImageProviderError) {
    return error;
  }

  const message = error instanceof Error ? error.message : String(error);
  const lower = message.toLowerCase();

  if (
    lower.includes('api key') ||
    lower.includes('unauthenticated') ||
    lower.includes('permission') ||
    lower.includes('401') ||
    lower.includes('403')
  ) {
    return new ImageProviderError('AUTH', message, {
      retryable: false,
      provider,
      cause: error,
    });
  }
  if (lower.includes('429') || lower.includes('rate') || lower.includes('quota')) {
    return new ImageProviderError('RATE_LIMIT', message, {
      retryable: true,
      provider,
      cause: error,
    });
  }
  if (
    lower.includes('timeout') ||
    lower.includes('econnreset') ||
    lower.includes('network') ||
    lower.includes('fetch failed')
  ) {
    return new ImageProviderError('NETWORK', message, {
      retryable: true,
      provider,
      cause: error,
    });
  }
  return new ImageProviderError('PROVIDER_UNAVAILABLE', message, {
    retryable: true,
    provider,
    cause: error,
  });
}

export class GeminiImageProvider implements ImageProvider {
  readonly id = 'gemini' as const;
  readonly model: string;
  private readonly client: GoogleGenAI;
  private readonly timeoutMs: number;

  constructor(options?: { apiKey?: string; model?: string; timeoutMs?: number }) {
    const apiKey = options?.apiKey ?? env.IMAGE_API_KEY;
    if (!apiKey) {
      throw new ImageProviderError(
        'CONFIG',
        'IMAGE_API_KEY is required for gemini image provider',
        { retryable: false, provider: 'gemini' },
      );
    }
    this.model = options?.model ?? (env.IMAGE_MODEL || 'imagen-4.0-generate-001');
    if (this.model.startsWith('gpt-') || this.model.startsWith('dall-e')) {
      throw new ImageProviderError(
        'CONFIG',
        `Model "${this.model}" is incompatible with gemini image provider`,
        { retryable: false, provider: 'gemini' },
      );
    }
    this.timeoutMs = options?.timeoutMs ?? env.IMAGE_TIMEOUT_MS;
    this.client = new GoogleGenAI({ apiKey });
  }

  getInfo(): ImageProviderInfo {
    return {
      id: this.id,
      label: 'Google Imagen / Gemini Images',
      configured: Boolean(env.IMAGE_API_KEY),
      requiresApiKey: true,
      defaultModel: this.model,
    };
  }

  async generateImage(request: ImageGenerateRequest): Promise<ImageGenerateResult> {
    const started = Date.now();
    const parsed = parseImageGenerateRequest(request);
    const dims = resolveImageDimensions({
      ...(parsed.aspectRatio !== undefined ? { aspectRatio: parsed.aspectRatio } : {}),
      ...(parsed.width !== undefined ? { width: parsed.width } : {}),
      ...(parsed.height !== undefined ? { height: parsed.height } : {}),
      defaultAspectRatio: '9:16',
    });
    const format = parsed.outputFormat ?? env.IMAGE_DEFAULT_FORMAT;
    const mimeType = mapMimeType(format);

    // Imagen supports negativePrompt via config when available on the SDK.
    const prompt = parsed.prompt;

    try {
      const response = await withImageTimeout(
        this.client.models.generateImages({
          model: this.model,
          prompt,
          config: {
            numberOfImages: 1,
            outputMimeType: mimeType,
            aspectRatio: mapGeminiAspectRatio(dims.aspectRatio),
            ...(parsed.negativePrompt
              ? { negativePrompt: parsed.negativePrompt }
              : {}),
          },
        }),
        parsed.timeoutMs ?? this.timeoutMs,
        this.id,
      );

      const generated = response.generatedImages?.[0];
      const imageBytes = generated?.image?.imageBytes;
      if (!imageBytes) {
        throw new ImageProviderError(
          'INVALID_RESPONSE',
          'Gemini/Imagen response missing image bytes',
          { retryable: true, provider: this.id },
        );
      }

      return {
        bytes: Buffer.from(imageBytes, 'base64'),
        mimeType,
        format,
        width: dims.width,
        height: dims.height,
        provider: this.id,
        model: this.model,
        durationMs: Date.now() - started,
        finishedAt: new Date().toISOString(),
        usage: {
          inputTokens: null,
          outputTokens: null,
          totalTokens: null,
        },
        revisedPrompt: null,
      };
    } catch (error) {
      throw normalizeGeminiError(error, this.id);
    }
  }
}
