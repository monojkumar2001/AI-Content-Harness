import { z } from 'zod';
import type {
  VideoAspectRatio,
  VideoGenerateRequest,
  VideoSourceImage,
} from '../types/video.types.js';

export const videoAspectRatioSchema = z.enum(['9:16', '16:9', '1:1']);
export const videoFormatSchema = z.enum(['mp4']);

export const videoSourceImageSchema = z.object({
  bytes: z.instanceof(Buffer).refine((buf) => buf.length > 0, 'Source image bytes required'),
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
  assetId: z.string().uuid().optional(),
  width: z.number().int().positive().max(8192).optional(),
  height: z.number().int().positive().max(8192).optional(),
});

export const videoGenerateRequestSchema = z.object({
  prompt: z.string().trim().min(1).max(8000),
  negativePrompt: z.string().trim().min(1).max(2000).optional(),
  sourceImage: videoSourceImageSchema,
  durationSeconds: z.number().int().min(1).max(30).optional(),
  aspectRatio: videoAspectRatioSchema.optional(),
  resolution: z.string().trim().min(1).max(32).optional(),
  outputFormat: videoFormatSchema.optional(),
  model: z.string().trim().min(1).max(120).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  requestId: z.string().trim().min(1).max(200).optional(),
  timeoutMs: z.number().int().positive().max(900000).optional(),
  pollIntervalMs: z.number().int().positive().max(60000).optional(),
  providerConfig: z.record(z.string(), z.unknown()).optional(),
});

const ASPECT_DIMENSIONS: Record<VideoAspectRatio, { width: number; height: number }> = {
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
  '1:1': { width: 1080, height: 1080 },
};

export function resolveVideoDimensions(input: {
  aspectRatio?: VideoAspectRatio | undefined;
  width?: number | undefined;
  height?: number | undefined;
  defaultAspectRatio?: VideoAspectRatio | undefined;
}): { width: number; height: number; aspectRatio: VideoAspectRatio } {
  if (input.width && input.height) {
    return {
      width: input.width,
      height: input.height,
      aspectRatio: input.aspectRatio ?? (input.height >= input.width ? '9:16' : '16:9'),
    };
  }
  const aspectRatio = input.aspectRatio ?? input.defaultAspectRatio ?? '9:16';
  const dims = ASPECT_DIMENSIONS[aspectRatio];
  return { width: dims.width, height: dims.height, aspectRatio };
}

export function parseVideoGenerateRequest(raw: unknown): VideoGenerateRequest {
  const parsed = videoGenerateRequestSchema.parse(raw);
  const sourceImage: VideoSourceImage = {
    bytes: parsed.sourceImage.bytes,
    mimeType: parsed.sourceImage.mimeType,
  };
  if (parsed.sourceImage.assetId !== undefined) {
    sourceImage.assetId = parsed.sourceImage.assetId;
  }
  if (parsed.sourceImage.width !== undefined) {
    sourceImage.width = parsed.sourceImage.width;
  }
  if (parsed.sourceImage.height !== undefined) {
    sourceImage.height = parsed.sourceImage.height;
  }

  const request: VideoGenerateRequest = {
    prompt: parsed.prompt,
    sourceImage,
  };
  if (parsed.negativePrompt !== undefined) request.negativePrompt = parsed.negativePrompt;
  if (parsed.durationSeconds !== undefined) request.durationSeconds = parsed.durationSeconds;
  if (parsed.aspectRatio !== undefined) request.aspectRatio = parsed.aspectRatio;
  if (parsed.resolution !== undefined) request.resolution = parsed.resolution;
  if (parsed.outputFormat !== undefined) request.outputFormat = parsed.outputFormat;
  if (parsed.model !== undefined) request.model = parsed.model;
  if (parsed.metadata !== undefined) request.metadata = parsed.metadata;
  if (parsed.requestId !== undefined) request.requestId = parsed.requestId;
  if (parsed.timeoutMs !== undefined) request.timeoutMs = parsed.timeoutMs;
  if (parsed.pollIntervalMs !== undefined) request.pollIntervalMs = parsed.pollIntervalMs;
  if (parsed.providerConfig !== undefined) request.providerConfig = parsed.providerConfig;
  return request;
}
