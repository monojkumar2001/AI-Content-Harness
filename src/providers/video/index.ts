/**
 * Phase 6 video provider layer.
 * Legacy `createVideoProvider().generateStub(...)` is preserved for src/pipelines/.
 */
import { writeFile } from 'node:fs/promises';
import { MockVideoProvider as Phase6MockVideoProvider } from './providers/mock-video.provider.js';
import { videoProviderService } from './services/video-provider.service.js';

export type {
  VideoGenerateRequest,
  VideoGenerateResult,
  VideoProviderInfo,
  VideoProviderName,
  VideoFormat,
  VideoAspectRatio,
  VideoSourceImage,
} from './types/video.types.js';
export type { VideoProvider } from './interfaces/video-provider.interface.js';
export { VideoProviderError, isRetryableVideoError } from './errors/video-provider.error.js';
export { videoProviderService } from './services/video-provider.service.js';
export { MockVideoProvider } from './providers/mock-video.provider.js';
export { GeminiVideoProvider } from './providers/gemini-video.provider.js';
export {
  parseVideoGenerateRequest,
  resolveVideoDimensions,
} from './schemas/video-request.schema.js';
export { validateVideoBytes, detectVideoFormat, hasMp4FtypSignature } from './validation/video-file.js';

/** @deprecated Legacy interface used by src/pipelines/shared.ts */
export interface VideoStubRequest {
  title: string;
  durationSec: number;
}

/** @deprecated Legacy interface used by src/pipelines/shared.ts */
export interface VideoStubResult {
  path: string;
  durationSec: number;
  provider: string;
}

/** @deprecated Legacy interface used by src/pipelines/shared.ts */
export interface LegacyVideoProvider {
  readonly name: string;
  generateStub(request: VideoStubRequest, outputPath: string): Promise<VideoStubResult>;
}

class LegacyMockVideoAdapter implements LegacyVideoProvider {
  readonly name = 'mock-video';

  async generateStub(
    request: VideoStubRequest,
    outputPath: string,
  ): Promise<VideoStubResult> {
    // Preserve prior stub behavior: JSON sidecar metadata (not a media file).
    await writeFile(
      outputPath,
      JSON.stringify(
        {
          title: request.title,
          durationSec: request.durationSec,
          provider: this.name,
          note: 'legacy stub — Phase 6 uses videoProviderService for scene videos',
        },
        null,
        2,
      ),
      'utf8',
    );
    return {
      path: outputPath,
      durationSec: request.durationSec,
      provider: this.name,
    };
  }
}

/** @deprecated Prefer videoProviderService */
export function createVideoProvider(): LegacyVideoProvider {
  return new LegacyMockVideoAdapter();
}

// Keep Phase6 mock constructible for tests via re-export above.
void Phase6MockVideoProvider;
void videoProviderService;

export type VideoProviderCompat = LegacyVideoProvider;
