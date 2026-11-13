import type { PromptBuilder } from '../types.js';

export const customScenePlanPrompt: PromptBuilder = (context) => ({
  systemInstruction: 'You create flexible scene plans. Return only valid JSON.',
  prompt: `Create a custom scene plan for topic "${context.topic}". Previous outputs: ${JSON.stringify(context.previousOutputs ?? {})}`,
});
