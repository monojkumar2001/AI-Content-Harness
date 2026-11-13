import type { PromptBuilder } from '../types.js';

export const generalScenePlanPrompt: PromptBuilder = (context) => {
  const script = context.previousOutputs?.generate_script_mock;
  return {
    systemInstruction:
      'You are a short-form video director. Convert scripts into numbered scene plans. Return only valid JSON.',
    prompt: `Create a scene plan for this short-form video.

Topic: ${context.topic}
Platform: ${context.targetPlatform ?? 'youtube'}
Audience: ${context.targetAudience ?? 'general viewers'}
Language: ${context.language ?? 'en'}
Duration target (seconds): ${context.durationSeconds ?? 30}
Tone: ${context.tone ?? 'engaging educational'}

Script JSON:
${JSON.stringify(script ?? {}, null, 2)}

Requirements:
- Sequential scene_number starting at 1
- Positive duration_seconds
- Clear narration and visual_description
- Useful on_screen_text
- Simple transition labels
- Total duration near the target`,
  };
};
