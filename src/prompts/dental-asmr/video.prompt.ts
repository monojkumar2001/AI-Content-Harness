import type { SceneVideoPromptInput } from '../general/video.prompt.js';

export function dentalAsmrVideoPrompt(input: SceneVideoPromptInput): {
  prompt: string;
  negativePrompt: string;
} {
  const continuity =
    input.previousMotionHints && input.previousMotionHints.length > 0
      ? `Preserve clinical continuity with prior clips: ${input.previousMotionHints.slice(0, 3).join('; ')}.`
      : 'Preserve the same dental subject, clinic environment, and soft lighting as the source image.';

  const motion =
    input.motionHint?.trim() ||
    'Controlled procedural motion only: slow camera ease, gentle instrument or hand movement, calm ASMR pacing.';

  const prompt = [
    `Animate the provided clinical source image into a calm ${input.durationSeconds}s educational dental ASMR clip.`,
    'Non-diagnostic and non-instructional: do not show DIY dental procedures for viewers to perform.',
    `Topic: ${input.topic}. Platform: ${input.targetPlatform}. Language: ${input.language}.`,
    input.tone ? `Tone: ${input.tone}.` : 'Tone: calm clinical ASMR.',
    `Aspect ratio: ${input.aspectRatio}.`,
    `Scene ${input.sceneNumber}: ${input.visualDescription}.`,
    motion,
    continuity,
    'Realistic clinic lighting; no exaggerated medical claims; no gore.',
    'Do not introduce unrelated objects or sudden scene changes.',
    'No voiceover, music bed, or subtitle burn-in in this phase.',
    input.onScreenText
      ? `Educational on-screen text, if any, may softly match: "${input.onScreenText}".`
      : 'Avoid random medical banners or fake charts.',
  ]
    .filter(Boolean)
    .join(' ');

  const negativePrompt = [
    'gore',
    'blood',
    'graphic surgery',
    'horror',
    'DIY dental procedure',
    'misleading medical claims',
    'sudden scene change',
    'unrelated objects',
    'voiceover',
    'background music',
    'watermark',
    'flicker',
    'distorted teeth',
  ].join(', ');

  return { prompt, negativePrompt };
}

export type { SceneVideoPromptInput };
