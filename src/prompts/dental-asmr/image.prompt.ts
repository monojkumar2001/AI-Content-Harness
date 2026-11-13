import type { ImageAspectRatio } from '../../providers/image/types/image.types.js';
import type { SceneImagePromptInput } from '../general/image.prompt.js';

export function dentalAsmrImagePrompt(input: SceneImagePromptInput): {
  prompt: string;
  negativePrompt: string;
} {
  const continuity =
    input.previousVisualHints && input.previousVisualHints.length > 0
      ? `Preserve clinical continuity with prior frames: ${input.previousVisualHints.slice(0, 3).join('; ')}.`
      : 'Keep a consistent clinic environment, lighting temperature, and camera language.';

  const textGuidance =
    input.onScreenText && input.onScreenText.trim().length > 0
      ? `On-screen educational label may softly include: "${input.onScreenText.trim()}".`
      : 'Avoid random text overlays, charts with fake numbers, or alarming medical banners.';

  const prompt = [
    'Photorealistic educational dental visualization for calm ASMR-style short-form content.',
    'Non-diagnostic and non-instructional: do not depict step-by-step procedures a viewer should perform.',
    'Professional dental clinic setting with soft lighting, clean instruments, and a reassuring atmosphere.',
    `Topic: ${input.topic}.`,
    `Platform: ${input.targetPlatform}. Language: ${input.language}.`,
    input.tone ? `Tone: ${input.tone}.` : 'Tone: calm clinical ASMR.',
    `Aspect ratio: ${input.aspectRatio}.`,
    `Scene ${input.sceneNumber}: ${input.visualDescription}.`,
    continuity,
    textGuidance,
    'Before/after continuity should remain subtle and realistic — no exaggerated medical claims.',
    'No gore, no graphic trauma, no unnecessary blood or invasive close-ups.',
  ]
    .filter(Boolean)
    .join(' ');

  const negativePrompt = [
    'gore',
    'blood',
    'graphic surgery',
    'horror',
    'exaggerated disease',
    'misleading medical claims',
    'DIY dental procedure instructions',
    'watermark',
    'blurry',
    'distorted teeth',
    'unreadable text',
  ].join(', ');

  return { prompt, negativePrompt };
}

export type { SceneImagePromptInput };
