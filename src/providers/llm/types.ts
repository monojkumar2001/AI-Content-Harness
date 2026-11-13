import type { PipelineId, ScriptDocument } from '../../core/types.js';

export interface ScriptRequest {
  topic: string;
  pipelineId: PipelineId;
  styleHints?: string[];
}

export interface LlmProvider {
  readonly name: string;
  generateScript(input: ScriptRequest): Promise<unknown>;
  generateImagePrompts(script: ScriptDocument, pipelineId: PipelineId): Promise<unknown>;
}
