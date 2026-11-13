import type { PromptBuilder } from '../types.js';

export const dentalAsmrScenePlanPrompt: PromptBuilder = (context) => {
  const script = context.previousOutputs?.generate_dental_script_mock;
  return {
    systemInstruction:
      'You design calm dental ASMR scene plans for professional educational shorts. Return only valid JSON.',
    prompt: `Create a dental ASMR scene plan.

Topic: ${context.topic}
Platform: ${context.targetPlatform ?? 'youtube'}
Audience: ${context.targetAudience ?? 'adults interested in oral care education'}
Language: ${context.language ?? 'en'}
Duration target (seconds): ${context.durationSeconds ?? 30}
Tone: ${context.tone ?? 'calm clinical ASMR'}

Script JSON:
${JSON.stringify(script ?? {}, null, 2)}

Requirements:
- Soft lighting and professional clinic visuals
- No gore or graphic medical imagery
- Whisper-friendly narration cues
- Sequential scene_number starting at 1
- Visual descriptions suitable for later AI image/video generation`,
  };
};
