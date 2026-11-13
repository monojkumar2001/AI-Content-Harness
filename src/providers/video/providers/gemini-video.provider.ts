import { GoogleGenAI } from '@google/genai';
import { env } from '../../../config/env.js';
import { VideoProviderError } from '../errors/video-provider.error.js';
import type { VideoProvider } from '../interfaces/video-provider.interface.js';
import {
  parseVideoGenerateRequest,
  resolveVideoDimensions,
} from '../schemas/video-request.schema.js';
import type {
  VideoGenerateRequest,
  VideoGenerateResult,
  VideoProviderInfo,
} from '../types/video.types.js';
import { sleep, withVideoTimeout } from '../utils/timeout.js';

/**
 * Gemini/Veo image-to-video via official @google/genai:
 * - ai.models.generateVideos({ model, prompt, image, config })
 * - ai.operations.getVideosOperation({ operation })
 *
 * Verified against SDK typings and Google codegen docs.
 * Default model: veo-3.0-fast-generate-001 (GA-style id from official examples).
 * Note: Veo 3.1 *preview* IDs on the Gemini API were shut down; prefer GA model ids.
 */
function normalizeGeminiError(error: unknown, provider: string): VideoProviderError {
  if (error instanceof VideoProviderError) {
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
    return new VideoProviderError('AUTH', message, {
      retryable: false,
      provider,
      cause: error,
    });
  }
  if (lower.includes('429') || lower.includes('rate') || lower.includes('quota')) {
    return new VideoProviderError('RATE_LIMIT', message, {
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
    return new VideoProviderError('NETWORK', message, {
      retryable: true,
      provider,
      cause: error,
    });
  }
  return new VideoProviderError('PROVIDER_UNAVAILABLE', message, {
    retryable: true,
    provider,
    cause: error,
  });
}

async function downloadVideoBytes(
  video: { videoBytes?: string; uri?: string },
  apiKey: string,
  provider: string,
): Promise<Buffer> {
  if (video.videoBytes) {
    return Buffer.from(video.videoBytes, 'base64');
  }
  if (!video.uri) {
    throw new VideoProviderError('INVALID_RESPONSE', 'Video response missing bytes and uri', {
      retryable: true,
      provider,
    });
  }

  const url = new URL(video.uri);
  if (!url.searchParams.has('key')) {
    url.searchParams.set('key', apiKey);
  }
  const response = await fetch(url.toString());
  if (!response.ok) {
    throw new VideoProviderError(
      'NETWORK',
      `Failed to download generated video (HTTP ${response.status})`,
      { retryable: true, provider, details: { status: response.status } },
    );
  }
  return Buffer.from(await response.arrayBuffer());
}

export class GeminiVideoProvider implements VideoProvider {
  readonly id = 'gemini' as const;
  readonly model: string;
  private readonly client: GoogleGenAI;
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly pollIntervalMs: number;

  constructor(options?: {
    apiKey?: string;
    model?: string;
    timeoutMs?: number;
    pollIntervalMs?: number;
  }) {
    const apiKey = options?.apiKey ?? env.VIDEO_API_KEY;
    if (!apiKey) {
      throw new VideoProviderError(
        'CONFIG',
        'VIDEO_API_KEY is required for gemini video provider',
        { retryable: false, provider: 'gemini' },
      );
    }
    this.apiKey = apiKey;
    this.model = options?.model ?? (env.VIDEO_MODEL || 'veo-3.0-fast-generate-001');
    if (this.model.startsWith('gpt-') || this.model.startsWith('dall-e') || this.model.startsWith('sora')) {
      throw new VideoProviderError(
        'CONFIG',
        `Model "${this.model}" is incompatible with gemini video provider`,
        { retryable: false, provider: 'gemini' },
      );
    }
    this.timeoutMs = options?.timeoutMs ?? env.VIDEO_TIMEOUT_MS;
    this.pollIntervalMs = options?.pollIntervalMs ?? env.VIDEO_POLL_INTERVAL_MS;
    this.client = new GoogleGenAI({ apiKey });
  }

  getInfo(): VideoProviderInfo {
    return {
      id: this.id,
      label: 'Google Gemini Veo (image-to-video)',
      configured: Boolean(env.VIDEO_API_KEY),
      requiresApiKey: true,
      defaultModel: this.model,
      supportsImageToVideo: true,
      supportsAsyncOperations: true,
    };
  }

  async generateVideo(request: VideoGenerateRequest): Promise<VideoGenerateResult> {
    const started = Date.now();
    const parsed = parseVideoGenerateRequest(request);
    const dims = resolveVideoDimensions({
      ...(parsed.aspectRatio !== undefined ? { aspectRatio: parsed.aspectRatio } : {}),
      ...(parsed.sourceImage.width !== undefined ? { width: parsed.sourceImage.width } : {}),
      ...(parsed.sourceImage.height !== undefined ? { height: parsed.sourceImage.height } : {}),
      defaultAspectRatio: '9:16',
    });
    const durationSeconds =
      parsed.durationSeconds ?? env.VIDEO_DEFAULT_DURATION_SECONDS;
    const timeoutMs = parsed.timeoutMs ?? this.timeoutMs;
    const pollIntervalMs = parsed.pollIntervalMs ?? this.pollIntervalMs;
    const model = parsed.model ?? this.model;

    try {
      const operationPromise = this.client.models.generateVideos({
        model,
        prompt: parsed.prompt,
        image: {
          imageBytes: parsed.sourceImage.bytes.toString('base64'),
          mimeType: parsed.sourceImage.mimeType,
        },
        config: {
          numberOfVideos: 1,
          durationSeconds,
          aspectRatio: dims.aspectRatio,
          ...(parsed.resolution || env.VIDEO_DEFAULT_RESOLUTION
            ? { resolution: parsed.resolution || env.VIDEO_DEFAULT_RESOLUTION }
            : {}),
          ...(parsed.negativePrompt ? { negativePrompt: parsed.negativePrompt } : {}),
          // Phase 6: video-only clips — disable native audio when the API supports it.
          generateAudio: false,
        },
      });

      let operation = await withVideoTimeout(operationPromise, timeoutMs, this.id);

      while (!operation.done) {
        if (Date.now() - started > timeoutMs) {
          throw new VideoProviderError(
            'TIMEOUT',
            `Video generation operation timed out after ${timeoutMs}ms`,
            {
              retryable: true,
              provider: this.id,
              details: { operationId: operation.name ?? null },
            },
          );
        }
        await sleep(pollIntervalMs);
        operation = await withVideoTimeout(
          this.client.operations.getVideosOperation({ operation }),
          Math.max(10_000, pollIntervalMs * 2),
          this.id,
        );
      }

      if (operation.error) {
        throw new VideoProviderError(
          'PROVIDER_UNAVAILABLE',
          'Gemini/Veo video operation failed',
          {
            retryable: true,
            provider: this.id,
            details: { operationId: operation.name ?? null, error: operation.error },
          },
        );
      }

      const generated = operation.response?.generatedVideos?.[0]?.video;
      if (!generated) {
        throw new VideoProviderError(
          'INVALID_RESPONSE',
          'Gemini/Veo response missing generated video',
          { retryable: true, provider: this.id },
        );
      }

      const bytes = await withVideoTimeout(
        downloadVideoBytes(generated, this.apiKey, this.id),
        Math.max(30_000, timeoutMs / 5),
        this.id,
      );

      return {
        bytes,
        mimeType: 'video/mp4',
        format: 'mp4',
        width: dims.width,
        height: dims.height,
        durationSeconds,
        aspectRatio: dims.aspectRatio,
        resolution: parsed.resolution ?? (env.VIDEO_DEFAULT_RESOLUTION || null),
        provider: this.id,
        model,
        durationMs: Date.now() - started,
        finishedAt: new Date().toISOString(),
        usage: {
          inputTokens: null,
          outputTokens: null,
          totalTokens: null,
        },
        operationId: operation.name ?? null,
        generationStatus: 'completed',
        isMockFixture: false,
      };
    } catch (error) {
      throw normalizeGeminiError(error, this.id);
    }
  }
}
