import OpenAI from 'openai';
import { env } from '../../../config/env.js';
import { ImageProviderError } from '../errors/image-provider.error.js';
import type { ImageProvider } from '../interfaces/image-provider.interface.js';
import {
  openaiSizeForDimensions,
  parseImageGenerateRequest,
  resolveImageDimensions,
} from '../schemas/image-request.schema.js';
import type {
  ImageFormat,
  ImageGenerateRequest,
  ImageGenerateResult,
  ImageProviderInfo,
  ImageQuality,
} from '../types/image.types.js';
import { withImageTimeout } from '../utils/timeout.js';

function mapOpenAiQuality(
  quality: ImageQuality | undefined,
): 'low' | 'medium' | 'high' | 'auto' | 'standard' | 'hd' {
  if (!quality || quality === 'standard') return 'medium';
  if (quality === 'hd') return 'high';
  if (quality === 'low' || quality === 'medium' || quality === 'high' || quality === 'auto') {
    return quality;
  }
  return 'medium';
}

function mapOpenAiFormat(format: ImageFormat | undefined): 'png' | 'jpeg' | 'webp' {
  if (format === 'jpeg' || format === 'webp' || format === 'png') {
    return format;
  }
  return 'png';
}

function normalizeOpenAiError(error: unknown, provider: string): ImageProviderError {
  if (error instanceof ImageProviderError) {
    return error;
  }

  const err = error as {
    status?: number;
    code?: string;
    message?: string;
    error?: { message?: string; type?: string; code?: string };
  };
  const status = err.status;
  const message =
    err.error?.message ?? err.message ?? 'OpenAI image generation failed';

  if (status === 401 || status === 403 || err.code === 'invalid_api_key') {
    return new ImageProviderError('AUTH', message, {
      retryable: false,
      provider,
      details: { status },
      cause: error,
    });
  }
  if (status === 429) {
    return new ImageProviderError('RATE_LIMIT', message, {
      retryable: true,
      provider,
      details: { status },
      cause: error,
    });
  }
  if (err.code === 'ETIMEDOUT' || err.code === 'ECONNRESET' || err.code === 'ENOTFOUND') {
    return new ImageProviderError('NETWORK', message, {
      retryable: true,
      provider,
      cause: error,
    });
  }
  return new ImageProviderError('PROVIDER_UNAVAILABLE', message, {
    retryable: true,
    provider,
    details: { status },
    cause: error,
  });
}

export class OpenAiImageProvider implements ImageProvider {
  readonly id = 'openai' as const;
  readonly model: string;
  private readonly client: OpenAI;
  private readonly timeoutMs: number;

  constructor(options?: { apiKey?: string; model?: string; timeoutMs?: number }) {
    const apiKey = options?.apiKey ?? env.IMAGE_API_KEY;
    if (!apiKey) {
      throw new ImageProviderError(
        'CONFIG',
        'IMAGE_API_KEY is required for openai image provider',
        { retryable: false, provider: 'openai' },
      );
    }
    this.model = options?.model ?? (env.IMAGE_MODEL || 'gpt-image-2');
    if (this.model.startsWith('imagen-') || this.model.startsWith('gemini-')) {
      throw new ImageProviderError(
        'CONFIG',
        `Model "${this.model}" is incompatible with openai image provider`,
        { retryable: false, provider: 'openai' },
      );
    }
    this.timeoutMs = options?.timeoutMs ?? env.IMAGE_TIMEOUT_MS;
    this.client = new OpenAI({ apiKey });
  }

  getInfo(): ImageProviderInfo {
    return {
      id: this.id,
      label: 'OpenAI Images',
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
    const format = mapOpenAiFormat(parsed.outputFormat ?? env.IMAGE_DEFAULT_FORMAT);
    const quality = mapOpenAiQuality(parsed.quality ?? env.IMAGE_DEFAULT_QUALITY);

    // Fold negative guidance into the prompt — GPT Image has no negative_prompt field.
    const prompt = parsed.negativePrompt
      ? `${parsed.prompt}\n\nAvoid: ${parsed.negativePrompt}`
      : parsed.prompt;

    try {
      const response = await withImageTimeout(
        this.client.images.generate({
          model: this.model,
          prompt,
          n: 1,
          size: openaiSizeForDimensions(dims.width, dims.height),
          quality,
          output_format: format,
        }),
        parsed.timeoutMs ?? this.timeoutMs,
        this.id,
      );

      const image = response.data?.[0];
      const b64 = image?.b64_json;
      if (!b64) {
        throw new ImageProviderError(
          'INVALID_RESPONSE',
          'OpenAI image response missing b64_json',
          { retryable: true, provider: this.id },
        );
      }

      const usage = response.usage;
      return {
        bytes: Buffer.from(b64, 'base64'),
        mimeType: format === 'jpeg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png',
        format,
        width: dims.width,
        height: dims.height,
        provider: this.id,
        model: this.model,
        durationMs: Date.now() - started,
        finishedAt: new Date().toISOString(),
        usage: {
          inputTokens: usage?.input_tokens ?? null,
          outputTokens: usage?.output_tokens ?? null,
          totalTokens: usage?.total_tokens ?? null,
        },
        revisedPrompt: image.revised_prompt ?? null,
      };
    } catch (error) {
      throw normalizeOpenAiError(error, this.id);
    }
  }
}
