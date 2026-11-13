import { env } from '../../../config/env.js';
import { logger } from '../../../utils/logger.js';
import { VideoProviderError, isRetryableVideoError } from '../errors/video-provider.error.js';
import type { VideoProvider } from '../interfaces/video-provider.interface.js';
import { GeminiVideoProvider } from '../providers/gemini-video.provider.js';
import { MockVideoProvider } from '../providers/mock-video.provider.js';
import { parseVideoGenerateRequest } from '../schemas/video-request.schema.js';
import type {
  VideoGenerateRequest,
  VideoGenerateResult,
  VideoProviderInfo,
  VideoProviderName,
} from '../types/video.types.js';
import { sleep } from '../utils/timeout.js';
import { validateVideoBytes } from '../validation/video-file.js';

const recentRequestIds = new Map<string, VideoGenerateResult>();

export class VideoProviderService {
  private provider: VideoProvider | null = null;

  getSelectedProviderName(): VideoProviderName {
    return env.VIDEO_PROVIDER;
  }

  listProviders(): VideoProviderInfo[] {
    return [
      {
        id: 'mock',
        label: 'Mock Video Provider',
        configured: true,
        requiresApiKey: false,
        defaultModel: 'mock-video-v1',
        supportsImageToVideo: true,
        supportsAsyncOperations: false,
      },
      {
        id: 'gemini',
        label: 'Google Gemini Veo (image-to-video)',
        configured: Boolean(env.VIDEO_API_KEY),
        requiresApiKey: true,
        defaultModel:
          env.VIDEO_PROVIDER === 'gemini' ? env.VIDEO_MODEL : 'veo-3.0-fast-generate-001',
        supportsImageToVideo: true,
        supportsAsyncOperations: true,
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
      supportsImageToVideo: selected.getInfo().supportsImageToVideo,
      supportsAsyncOperations: selected.getInfo().supportsAsyncOperations,
      timeoutMs: env.VIDEO_TIMEOUT_MS,
      pollIntervalMs: env.VIDEO_POLL_INTERVAL_MS,
      maxRetries: env.VIDEO_MAX_RETRIES,
      defaultDurationSeconds: env.VIDEO_DEFAULT_DURATION_SECONDS,
      defaultAspectRatio: env.VIDEO_DEFAULT_ASPECT_RATIO,
      defaultResolution: env.VIDEO_DEFAULT_RESOLUTION || null,
      maxFileBytes: env.VIDEO_MAX_FILE_BYTES,
    };
  }

  getProvider(): VideoProvider {
    if (this.provider) {
      return this.provider;
    }
    this.provider = this.createProvider(env.VIDEO_PROVIDER);
    return this.provider;
  }

  resetProviderForTests(): void {
    this.provider = null;
    recentRequestIds.clear();
  }

  setProviderForTests(provider: VideoProvider): void {
    this.provider = provider;
    recentRequestIds.clear();
  }

  createProvider(name: VideoProviderName): VideoProvider {
    if (name === 'mock') {
      return new MockVideoProvider(env.VIDEO_MODEL || 'mock-video-v1');
    }
    if (name === 'gemini') {
      return new GeminiVideoProvider();
    }
    throw new VideoProviderError('CONFIG', `Unsupported video provider: ${String(name)}`, {
      retryable: false,
    });
  }

  async generateVideo(request: VideoGenerateRequest): Promise<VideoGenerateResult> {
    const parsed = parseVideoGenerateRequest(request);
    if (parsed.requestId && recentRequestIds.has(parsed.requestId)) {
      return recentRequestIds.get(parsed.requestId)!;
    }

    const result = await this.withRetries(() =>
      this.getProvider().generateVideo({
        ...parsed,
        durationSeconds: parsed.durationSeconds ?? env.VIDEO_DEFAULT_DURATION_SECONDS,
        aspectRatio: parsed.aspectRatio ?? env.VIDEO_DEFAULT_ASPECT_RATIO,
        ...(env.VIDEO_DEFAULT_RESOLUTION || parsed.resolution
          ? { resolution: parsed.resolution ?? env.VIDEO_DEFAULT_RESOLUTION }
          : {}),
        outputFormat: parsed.outputFormat ?? 'mp4',
        timeoutMs: parsed.timeoutMs ?? env.VIDEO_TIMEOUT_MS,
        pollIntervalMs: parsed.pollIntervalMs ?? env.VIDEO_POLL_INTERVAL_MS,
      }),
    );

    validateVideoBytes(result.bytes, {
      maxBytes: env.VIDEO_MAX_FILE_BYTES,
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
        durationSeconds: result.durationSeconds,
        operationId: result.operationId,
        isMockFixture: result.isMockFixture,
        usage: result.usage,
        requestId: parsed.requestId ?? null,
        bytes: result.bytes.length,
      },
      'Video generation completed',
    );

    if (parsed.requestId) {
      recentRequestIds.set(parsed.requestId, result);
    }
    return result;
  }

  private async withRetries<T>(fn: () => Promise<T>): Promise<T> {
    let attempt = 0;
    let lastError: unknown;
    const maxAttempts = Math.max(1, env.VIDEO_MAX_RETRIES);

    while (attempt < maxAttempts) {
      attempt += 1;
      try {
        return await fn();
      } catch (error) {
        lastError = error;
        if (!isRetryableVideoError(error) || attempt >= maxAttempts) {
          throw error;
        }
        const delay = Math.min(750 * 2 ** (attempt - 1), 8000);
        logger.warn(
          {
            attempt,
            maxAttempts,
            code: error instanceof VideoProviderError ? error.code : 'UNKNOWN',
          },
          'Retrying video provider call',
        );
        await sleep(delay);
      }
    }

    throw lastError;
  }
}

export const videoProviderService = new VideoProviderService();
