import type { PromptBuilder } from '../types.js';

export const dentalAsmrScriptPrompt: PromptBuilder = (context) => ({
  systemInstruction:
    'You write calm educational dental ASMR scripts. Content must be non-diagnostic and must not instruct viewers to perform dental procedures. Return only valid JSON.',
  prompt: `Create a calm dental ASMR short-form script.

Topic: ${context.topic}
Title hint: ${context.title ?? context.topic}
Platform: ${context.targetPlatform ?? 'youtube'}
Audience: ${context.targetAudience ?? 'adults interested in oral care education'}
Language: ${context.language ?? 'en'}
Duration target (seconds): ${context.durationSeconds ?? 30}
Tone: ${context.tone ?? 'calm clinical ASMR'}
Pipeline: ${context.pipelineType}
Project settings: ${JSON.stringify(context.projectSettings ?? {})}

Requirements:
- Educational and non-diagnostic
- No DIY dental procedure instructions
- Professional dental setting language
- Soft ASMR-friendly pacing
- Suitable for later visual generation (no gore)`,
});
