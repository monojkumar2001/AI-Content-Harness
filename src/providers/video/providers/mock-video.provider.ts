import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { detectFfmpegAvailability } from '../../../media/ffmpeg/services/ffmpeg-availability.service.js';
import { generateStillImageClip } from '../../../media/ffmpeg/services/still-clip.service.js';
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

/**
 * Minimal ISO BMFF buffer containing an `ftyp` box plus a free box marked MOCK.
 * This is intentionally NOT a playable video — assembly rejects isMockFixture=true.
 */
export const MOCK_VIDEO_FIXTURE = Buffer.from([
  0x00, 0x00, 0x00, 0x20, // box size 32
  0x66, 0x74, 0x79, 0x70, // ftyp
  0x69, 0x73, 0x6f, 0x6d, // major brand isom
  0x00, 0x00, 0x02, 0x00,
  0x69, 0x73, 0x6f, 0x6d,
  0x69, 0x73, 0x6f, 0x32,
  0x6d, 0x70, 0x34, 0x31,
  0x00, 0x00, 0x00, 0x14, // free box size 20
  0x66, 0x72, 0x65, 0x65, // free
  0x4d, 0x4f, 0x43, 0x4b, // MOCK
  0x56, 0x49, 0x44, 0x45, // VIDE
  0x4f, 0x00, 0x00, 0x00, // O...
]);

export class MockVideoProvider implements VideoProvider {
  readonly id = 'mock' as const;
  readonly model: string;

  constructor(model = 'mock-video-v1') {
    this.model = model;
  }

  getInfo(): VideoProviderInfo {
    return {
      id: this.id,
      label: 'Mock Video Provider',
      configured: true,
      requiresApiKey: false,
      defaultModel: this.model,
      supportsImageToVideo: true,
      supportsAsyncOperations: false,
    };
  }

  async generateVideo(request: VideoGenerateRequest): Promise<VideoGenerateResult> {
    const started = Date.now();
    const parsed = parseVideoGenerateRequest(request);
    const prompt = parsed.prompt;

    if (!parsed.sourceImage.bytes.length) {
      throw new VideoProviderError('INVALID_SOURCE_IMAGE', 'Source image bytes are required', {
        retryable: false,
        provider: this.id,
      });
    }

    if (prompt.includes('__FORCE_TIMEOUT__')) {
      throw new VideoProviderError('TIMEOUT', 'Forced mock video timeout', {
        retryable: true,
        provider: this.id,
      });
    }
    if (prompt.includes('__FORCE_RATE_LIMIT__')) {
      throw new VideoProviderError('RATE_LIMIT', 'Forced mock video rate limit', {
        retryable: true,
        provider: this.id,
      });
    }
    if (prompt.includes('__FORCE_AUTH__')) {
      throw new VideoProviderError('AUTH', 'Forced mock video auth failure', {
        retryable: false,
        provider: this.id,
      });
    }
    if (prompt.includes('__FORCE_INVALID_VIDEO__')) {
      return {
        bytes: Buffer.from('not-a-video'),
        mimeType: 'video/mp4',
        format: 'mp4',
        width: 1080,
        height: 1920,
        durationSeconds: parsed.durationSeconds ?? 5,
        aspectRatio: parsed.aspectRatio ?? '9:16',
        resolution: parsed.resolution ?? null,
        provider: this.id,
        model: this.model,
        durationMs: Date.now() - started,
        finishedAt: new Date().toISOString(),
        usage: { inputTokens: 8, outputTokens: 0, totalTokens: 8 },
        operationId: null,
        generationStatus: 'completed',
        isMockFixture: true,
      };
    }

    const dims = resolveVideoDimensions({
      ...(parsed.aspectRatio !== undefined ? { aspectRatio: parsed.aspectRatio } : {}),
      ...(parsed.sourceImage.width !== undefined ? { width: parsed.sourceImage.width } : {}),
      ...(parsed.sourceImage.height !== undefined ? { height: parsed.sourceImage.height } : {}),
      defaultAspectRatio: '9:16',
    });

    const characterLocked = parsed.metadata?.characterLocked === true;
    const durationSeconds = Math.min(
      characterLocked ? 30 : 3,
      Math.max(1, parsed.durationSeconds ?? 1),
    );

    // Prefer a real short local clip when FFmpeg is installed so pipelines can
    // assemble. Force non-playable fixture with __FORCE_MOCK_FIXTURE__.
    const forceFixture = prompt.includes('__FORCE_MOCK_FIXTURE__');
    if (!forceFixture) {
      const availability = await detectFfmpegAvailability();
      if (availability.ready) {
        const dir = await mkdtemp(path.join(tmpdir(), 'mock-video-'));
        const outputPath = path.join(dir, 'clip.mp4');
        const stillPath = path.join(dir, 'still.bin');
        try {
          await writeFile(stillPath, parsed.sourceImage.bytes);
          await generateStillImageClip({
            inputPath: stillPath,
            outputPath,
            width: dims.width,
            height: dims.height,
            durationSeconds,
          });
          const bytes = await readFile(outputPath);
          return {
            bytes,
            mimeType: 'video/mp4',
            format: 'mp4',
            width: dims.width,
            height: dims.height,
            durationSeconds,
            aspectRatio: dims.aspectRatio,
            resolution: parsed.resolution ?? '720p',
            provider: this.id,
            model: this.model,
            durationMs: Date.now() - started,
            finishedAt: new Date().toISOString(),
            usage: {
              inputTokens: Math.max(8, Math.ceil(prompt.length / 4)),
              outputTokens: 512,
              totalTokens: Math.max(8, Math.ceil(prompt.length / 4)) + 512,
            },
            operationId: `mock-ffmpeg-op-${Date.now()}`,
            generationStatus: 'completed',
            isMockFixture: false,
          };
        } catch {
          // Fall through to non-playable fixture.
        } finally {
          await rm(dir, { recursive: true, force: true }).catch(() => undefined);
        }
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 1));

    return {
      bytes: MOCK_VIDEO_FIXTURE,
      mimeType: 'video/mp4',
      format: 'mp4',
      width: dims.width,
      height: dims.height,
      durationSeconds: parsed.durationSeconds ?? 5,
      aspectRatio: dims.aspectRatio,
      resolution: parsed.resolution ?? '720p',
      provider: this.id,
      model: this.model,
      durationMs: Date.now() - started,
      finishedAt: new Date().toISOString(),
      usage: {
        inputTokens: Math.max(8, Math.ceil(prompt.length / 4)),
        outputTokens: 512,
        totalTokens: Math.max(8, Math.ceil(prompt.length / 4)) + 512,
      },
      operationId: `mock-op-${Date.now()}`,
      generationStatus: 'completed',
      isMockFixture: true,
    };
  }
}
