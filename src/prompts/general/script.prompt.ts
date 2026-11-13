import type { PromptBuilder } from '../types.js';

export const generalScriptPrompt: PromptBuilder = (context) => ({
  systemInstruction:
    'You are an expert short-form content writer. Return only valid JSON. Do not invent false facts.',
  prompt: `Create a short-form video script.

Topic: ${context.topic}
Title hint: ${context.title ?? context.topic}
Platform: ${context.targetPlatform ?? 'youtube'}
Audience: ${context.targetAudience ?? 'general viewers'}
Language: ${context.language ?? 'en'}
Duration target (seconds): ${context.durationSeconds ?? 30}
Tone: ${context.tone ?? 'engaging educational'}
Pipeline: ${context.pipelineType}

Requirements:
- Strong opening hook in the first sentence
- Coherent narrative
- No fabricated medical/financial claims
- Hashtags relevant to the topic
- estimated_duration_seconds near the duration target`,
});
