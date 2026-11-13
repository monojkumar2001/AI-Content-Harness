export type AiProviderName = 'mock' | 'gemini' | 'openai';

export interface AiUsage {
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
}

export interface AiTextRequest {
  prompt: string;
  systemInstruction?: string;
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
  requestId?: string;
}

export interface AiTextResult {
  provider: AiProviderName;
  model: string;
  text: string;
  usage: AiUsage;
  durationMs: number;
  finishedAt: string;
}

export interface AiStructuredRequest<T> extends AiTextRequest {
  schemaName: string;
  schemaDescription: string;
  parse: (raw: unknown) => T;
  repairHint?: string;
}

export interface AiStructuredResult<T> {
  provider: AiProviderName;
  model: string;
  data: T;
  rawText: string;
  usage: AiUsage;
  durationMs: number;
  finishedAt: string;
  validationStatus: 'valid' | 'repaired';
  attempts: number;
}

export interface AiProviderInfo {
  id: AiProviderName;
  label: string;
  configured: boolean;
  requiresApiKey: boolean;
  defaultModel: string;
}

export interface AiPromptContext {
  topic: string;
  title?: string;
  targetPlatform?: string;
  targetAudience?: string;
  language?: string;
  durationSeconds?: number;
  tone?: string;
  pipelineType: string;
  projectSettings?: Record<string, unknown>;
  previousOutputs?: Record<string, Record<string, unknown>>;
}
