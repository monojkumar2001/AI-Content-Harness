export type VideoProviderName = 'mock' | 'gemini';

export type VideoFormat = 'mp4';

export type VideoAspectRatio = '9:16' | '16:9' | '1:1';

export type VideoGenerationStatus =
  | 'queued'
  | 'processing'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface VideoProviderInfo {
  id: VideoProviderName;
  label: string;
  configured: boolean;
  requiresApiKey: boolean;
  defaultModel: string;
  supportsImageToVideo: boolean;
  supportsAsyncOperations: boolean;
}

export interface VideoUsage {
  inputTokens?: number | null;
  outputTokens?: number | null;
  totalTokens?: number | null;
}

export interface VideoSourceImage {
  bytes: Buffer;
  mimeType: string;
  assetId?: string;
  width?: number;
  height?: number;
}

export interface VideoGenerateRequest {
  prompt: string;
  negativePrompt?: string;
  sourceImage: VideoSourceImage;
  durationSeconds?: number;
  aspectRatio?: VideoAspectRatio;
  resolution?: string;
  outputFormat?: VideoFormat;
  model?: string;
  metadata?: Record<string, unknown>;
  requestId?: string;
  timeoutMs?: number;
  pollIntervalMs?: number;
  providerConfig?: Record<string, unknown>;
}

export interface VideoGenerateResult {
  bytes: Buffer;
  mimeType: string;
  format: VideoFormat;
  width: number;
  height: number;
  durationSeconds: number;
  aspectRatio: VideoAspectRatio;
  resolution: string | null;
  provider: VideoProviderName;
  model: string;
  durationMs: number;
  finishedAt: string;
  usage: VideoUsage;
  operationId: string | null;
  generationStatus: VideoGenerationStatus;
  isMockFixture: boolean;
}
