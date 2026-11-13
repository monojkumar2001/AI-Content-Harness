import type { PromptBuilder } from '../types.js';

export const customScriptPrompt: PromptBuilder = (context) => ({
  systemInstruction: 'You write flexible short-form scripts. Return only valid JSON.',
  prompt: `Create a custom short-form script for topic "${context.topic}".`,
});
