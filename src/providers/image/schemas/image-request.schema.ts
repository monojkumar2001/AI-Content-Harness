import { z } from 'zod';
import type { ImageAspectRatio, ImageDimensions, ImageGenerateRequest } from '../types/image.types.js';

export const imageAspectRatioSchema = z.enum(['9:16', '16:9', '1:1', '4:5', '3:4']);
export const imageFormatSchema = z.enum(['png', 'jpeg', 'webp']);
export const imageQualitySchema = z.enum(['standard', 'hd', 'low', 'medium', 'high', 'auto']);

export const imageGenerateRequestSchema = z.object({
  prompt: z.string().trim().min(1).max(8000),
  negativePrompt: z.string().trim().min(1).max(2000).optional(),
  aspectRatio: imageAspectRatioSchema.optional(),
  width: z.number().int().positive().max(4096).optional(),
  height: z.number().int().positive().max(4096).optional(),
  quality: imageQualitySchema.optional(),
  outputFormat: imageFormatSchema.optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  requestId: z.string().trim().min(1).max(200).optional(),
  timeoutMs: z.number().int().positive().max(600000).optional(),
});

const ASPECT_DIMENSIONS: Record<ImageAspectRatio, { width: number; height: number }> = {
  '9:16': { width: 1024, height: 1536 },
  '16:9': { width: 1536, height: 1024 },
  '1:1': { width: 1024, height: 1024 },
  '4:5': { width: 1024, height: 1280 },
  '3:4': { width: 1024, height: 1365 },
};

export function resolveImageDimensions(input: {
  aspectRatio?: ImageAspectRatio | undefined;
  width?: number | undefined;
  height?: number | undefined;
  defaultAspectRatio?: ImageAspectRatio | undefined;
}): ImageDimensions {
  if (input.width && input.height) {
    return {
      width: input.width,
      height: input.height,
      aspectRatio: input.aspectRatio ?? inferAspectRatio(input.width, input.height),
    };
  }

  const aspectRatio = input.aspectRatio ?? input.defaultAspectRatio ?? '9:16';
  const dims = ASPECT_DIMENSIONS[aspectRatio];
  return {
    width: dims.width,
    height: dims.height,
    aspectRatio,
  };
}

function inferAspectRatio(width: number, height: number): ImageAspectRatio {
  const ratio = width / height;
  if (Math.abs(ratio - 9 / 16) < 0.05) return '9:16';
  if (Math.abs(ratio - 16 / 9) < 0.05) return '16:9';
  if (Math.abs(ratio - 1) < 0.05) return '1:1';
  if (Math.abs(ratio - 4 / 5) < 0.05) return '4:5';
  if (Math.abs(ratio - 3 / 4) < 0.05) return '3:4';
  return ratio < 1 ? '9:16' : '16:9';
}

export function parseImageGenerateRequest(raw: unknown): ImageGenerateRequest {
  const parsed = imageGenerateRequestSchema.parse(raw);
  const request: ImageGenerateRequest = {
    prompt: parsed.prompt,
  };
  if (parsed.negativePrompt !== undefined) request.negativePrompt = parsed.negativePrompt;
  if (parsed.aspectRatio !== undefined) request.aspectRatio = parsed.aspectRatio;
  if (parsed.width !== undefined) request.width = parsed.width;
  if (parsed.height !== undefined) request.height = parsed.height;
  if (parsed.quality !== undefined) request.quality = parsed.quality;
  if (parsed.outputFormat !== undefined) request.outputFormat = parsed.outputFormat;
  if (parsed.metadata !== undefined) request.metadata = parsed.metadata;
  if (parsed.requestId !== undefined) request.requestId = parsed.requestId;
  if (parsed.timeoutMs !== undefined) request.timeoutMs = parsed.timeoutMs;
  return request;
}

export function openaiSizeForDimensions(width: number, height: number): string {
  // Prefer documented standard sizes when close; otherwise WIDTHxHEIGHT.
  const candidates = [
    '1024x1024',
    '1024x1536',
    '1536x1024',
    '1024x1792',
    '1792x1024',
  ] as const;
  const target = `${width}x${height}`;
  if ((candidates as readonly string[]).includes(target)) {
    return target;
  }
  if (width === height) return '1024x1024';
  if (height > width) return '1024x1536';
  return '1536x1024';
}
