export type ImageProviderName = 'mock' | 'gemini' | 'openai';

export type ImageFormat = 'png' | 'jpeg' | 'webp';

export type ImageAspectRatio = '9:16' | '16:9' | '1:1' | '4:5' | '3:4';

export type ImageQuality = 'standard' | 'hd' | 'low' | 'medium' | 'high' | 'auto';

export interface ImageProviderInfo {
  id: ImageProviderName;
  label: string;
  configured: boolean;
  requiresApiKey: boolean;
  defaultModel: string;
}

export interface ImageUsage {
  inputTokens?: number | null;
  outputTokens?: number | null;
  totalTokens?: number | null;
}

export interface ImageGenerateRequest {
  prompt: string;
  negativePrompt?: string;
  aspectRatio?: ImageAspectRatio;
  width?: number;
  height?: number;
  quality?: ImageQuality;
  outputFormat?: ImageFormat;
  metadata?: Record<string, unknown>;
  requestId?: string;
  timeoutMs?: number;
}

export interface ImageGenerateResult {
  bytes: Buffer;
  mimeType: string;
  format: ImageFormat;
  width: number;
  height: number;
  provider: ImageProviderName;
  model: string;
  durationMs: number;
  finishedAt: string;
  usage: ImageUsage;
  revisedPrompt?: string | null;
}

export interface ImageDimensions {
  width: number;
  height: number;
  aspectRatio: ImageAspectRatio;
}
