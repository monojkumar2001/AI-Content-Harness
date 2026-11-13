/**
 * Phase 5 image provider layer.
 * Legacy `createImageProvider().generate(request, outputPath)` is preserved for
 * older pipeline code under src/pipelines/.
 */
import { writeFile } from 'node:fs/promises';
import { MockImageProvider } from './providers/mock-image.provider.js';
import { imageProviderService } from './services/image-provider.service.js';
import type { ImageGenerateRequest } from './types/image.types.js';

export type {
  ImageGenerateRequest,
  ImageGenerateResult,
  ImageProviderInfo,
  ImageProviderName,
  ImageFormat,
  ImageAspectRatio,
  ImageQuality,
} from './types/image.types.js';
export type { ImageProvider } from './interfaces/image-provider.interface.js';
export { ImageProviderError, isRetryableImageError } from './errors/image-provider.error.js';
export { imageProviderService } from './services/image-provider.service.js';
export { MockImageProvider } from './providers/mock-image.provider.js';
export { OpenAiImageProvider } from './providers/openai-image.provider.js';
export { GeminiImageProvider } from './providers/gemini-image.provider.js';
export {
  parseImageGenerateRequest,
  resolveImageDimensions,
} from './schemas/image-request.schema.js';
export { validateImageBytes, detectImageFormat } from './validation/image-file.js';

/** @deprecated Legacy interface used by src/pipelines/shared.ts */
export interface LegacyImageGenerationRequest {
  prompt: string;
  negativePrompt?: string;
  width?: number;
  height?: number;
  seed?: number;
}

/** @deprecated Legacy interface used by src/pipelines/shared.ts */
export interface LegacyImageGenerationResult {
  path: string;
  width: number;
  height: number;
  provider: string;
}

/** @deprecated Legacy interface used by src/pipelines/shared.ts */
export interface LegacyImageProvider {
  readonly name: string;
  generate(
    request: LegacyImageGenerationRequest,
    outputPath: string,
  ): Promise<LegacyImageGenerationResult>;
}

class LegacyMockImageAdapter implements LegacyImageProvider {
  readonly name = 'mock-image';
  private readonly inner = new MockImageProvider();

  async generate(
    request: LegacyImageGenerationRequest,
    outputPath: string,
  ): Promise<LegacyImageGenerationResult> {
    const payload: ImageGenerateRequest = {
      prompt: request.prompt,
    };
    if (request.negativePrompt) {
      payload.negativePrompt = request.negativePrompt;
    }
    if (request.width) {
      payload.width = request.width;
    }
    if (request.height) {
      payload.height = request.height;
    }

    const result = await this.inner.generateImage(payload);
    await writeFile(outputPath, result.bytes);
    return {
      path: outputPath,
      width: request.width ?? result.width,
      height: request.height ?? result.height,
      provider: this.name,
    };
  }
}

/** @deprecated Prefer imageProviderService */
export function createImageProvider(): LegacyImageProvider {
  return new LegacyMockImageAdapter();
}

export type ImageGenerationRequest = LegacyImageGenerationRequest;
export type ImageGenerationResult = LegacyImageGenerationResult;
export type ImageProviderCompat = LegacyImageProvider;
