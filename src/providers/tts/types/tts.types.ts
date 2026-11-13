export type TtsProviderName = 'mock' | 'openai' | 'gemini';

export type TtsAudioFormat = 'mp3' | 'wav' | 'opus' | 'aac' | 'flac' | 'pcm';

export interface TtsProviderInfo {
  id: TtsProviderName;
  label: string;
  configured: boolean;
  requiresApiKey: boolean;
  defaultModel: string;
  maxInputChars: number;
}

export interface TtsUsage {
  inputTokens?: number | null;
  outputTokens?: number | null;
  totalTokens?: number | null;
  characters?: number | null;
}

export interface TtsGenerateRequest {
  text: string;
  voice?: string;
  language?: string;
  style?: string;
  speed?: number;
  outputFormat?: TtsAudioFormat;
  sampleRate?: number;
  model?: string;
  metadata?: Record<string, unknown>;
  requestId?: string;
  timeoutMs?: number;
}

export interface TtsGenerateResult {
  bytes: Buffer;
  mimeType: string;
  format: TtsAudioFormat;
  provider: TtsProviderName;
  model: string;
  voice: string;
  language: string;
  durationMs: number;
  finishedAt: string;
  usage: TtsUsage;
  isMockFixture: boolean;
  estimatedDurationSeconds: number | null;
}

export interface TextSegment {
  index: number;
  text: string;
  charOffset: number;
}
