import { ImageProviderError } from '../errors/image-provider.error.js';
import type { ImageProvider } from '../interfaces/image-provider.interface.js';
import {
  parseImageGenerateRequest,
  resolveImageDimensions,
} from '../schemas/image-request.schema.js';
import type {
  ImageGenerateRequest,
  ImageGenerateResult,
  ImageProviderInfo,
} from '../types/image.types.js';

/** Minimal valid 1x1 PNG used as a placeholder asset. */
export const MOCK_TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO5W2fQAAAAASUVORK5CYII=',
  'base64',
);

export class MockImageProvider implements ImageProvider {
  readonly id = 'mock' as const;
  readonly model: string;

  constructor(model = 'mock-image-v1') {
    this.model = model;
  }

  getInfo(): ImageProviderInfo {
    return {
      id: this.id,
      label: 'Mock Image Provider',
      configured: true,
      requiresApiKey: false,
      defaultModel: this.model,
    };
  }

  async generateImage(request: ImageGenerateRequest): Promise<ImageGenerateResult> {
    const started = Date.now();
    const parsed = parseImageGenerateRequest(request);
    const prompt = parsed.prompt;

    if (prompt.includes('__FORCE_TIMEOUT__')) {
      throw new ImageProviderError('TIMEOUT', 'Forced mock image timeout', {
        retryable: true,
        provider: this.id,
      });
    }
    if (prompt.includes('__FORCE_RATE_LIMIT__')) {
      throw new ImageProviderError('RATE_LIMIT', 'Forced mock image rate limit', {
        retryable: true,
        provider: this.id,
      });
    }
    if (prompt.includes('__FORCE_AUTH__')) {
      throw new ImageProviderError('AUTH', 'Forced mock image auth failure', {
        retryable: false,
        provider: this.id,
      });
    }
    if (prompt.includes('__FORCE_INVALID_IMAGE__')) {
      return {
        bytes: Buffer.from('not-an-image'),
        mimeType: 'image/png',
        format: 'png',
        width: 1,
        height: 1,
        provider: this.id,
        model: this.model,
        durationMs: Date.now() - started,
        finishedAt: new Date().toISOString(),
        usage: { inputTokens: 8, outputTokens: 0, totalTokens: 8 },
      };
    }

    const dims = resolveImageDimensions({
      ...(parsed.aspectRatio !== undefined ? { aspectRatio: parsed.aspectRatio } : {}),
      ...(parsed.width !== undefined ? { width: parsed.width } : {}),
      ...(parsed.height !== undefined ? { height: parsed.height } : {}),
      defaultAspectRatio: '9:16',
    });

    // Simulate brief generation latency for realistic duration metadata.
    await new Promise((resolve) => setTimeout(resolve, 1));

    return {
      bytes: MOCK_TINY_PNG,
      mimeType: 'image/png',
      format: parsed.outputFormat ?? 'png',
      width: dims.width,
      height: dims.height,
      provider: this.id,
      model: this.model,
      durationMs: Date.now() - started,
      finishedAt: new Date().toISOString(),
      usage: {
        inputTokens: Math.max(8, Math.ceil(prompt.length / 4)),
        outputTokens: 256,
        totalTokens: Math.max(8, Math.ceil(prompt.length / 4)) + 256,
      },
      revisedPrompt: null,
    };
  }
}
