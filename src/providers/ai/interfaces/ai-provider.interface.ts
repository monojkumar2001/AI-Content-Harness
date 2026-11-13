import type {
  AiProviderInfo,
  AiProviderName,
  AiStructuredRequest,
  AiStructuredResult,
  AiTextRequest,
  AiTextResult,
} from '../types/ai.types.js';

export interface AiProvider {
  readonly id: AiProviderName;
  readonly model: string;
  getInfo(): AiProviderInfo;
  generateText(request: AiTextRequest): Promise<AiTextResult>;
  generateStructuredOutput<T>(request: AiStructuredRequest<T>): Promise<AiStructuredResult<T>>;
}
