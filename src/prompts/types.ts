import type { AiPromptContext } from '../providers/ai/types/ai.types.js';

export type PromptBuilder = (context: AiPromptContext) => {
  systemInstruction: string;
  prompt: string;
};
