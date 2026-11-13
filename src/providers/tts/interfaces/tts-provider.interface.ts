import type {
  TtsGenerateRequest,
  TtsGenerateResult,
  TtsProviderInfo,
  TtsProviderName,
} from '../types/tts.types.js';

export interface TtsProvider {
  readonly id: TtsProviderName;
  readonly model: string;
  getInfo(): TtsProviderInfo;
  synthesize(request: TtsGenerateRequest): Promise<TtsGenerateResult>;
}
