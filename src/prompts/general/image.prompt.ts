import type { ImageAspectRatio } from '../../providers/image/types/image.types.js';

export interface SceneImagePromptInput {
  topic: string;
  targetPlatform: string;
  language: string;
  tone?: string;
  aspectRatio: ImageAspectRatio;
  sceneNumber: number;
  visualDescription: string;
  onScreenText?: string;
  narration?: string;
  previousVisualHints?: string[];
}

export function generalImagePrompt(input: SceneImagePromptInput): {
  prompt: string;
  negativePrompt: string;
} {
  const consistency =
    input.previousVisualHints && input.previousVisualHints.length > 0
      ? `Keep visual continuity with earlier scenes: ${input.previousVisualHints.slice(0, 3).join('; ')}.`
      : 'Maintain consistent characters, wardrobe, lighting, and environment across scenes.';

  const textGuidance =
    input.onScreenText && input.onScreenText.trim().length > 0
      ? `If text appears, it should be minimal and match: "${input.onScreenText.trim()}".`
      : 'Do not render random UI chrome, watermarks, captions, or unreadable text artifacts.';

  const prompt = [
    `Create a single high-quality vertical short-form video keyframe for ${input.targetPlatform}.`,
    `Topic: ${input.topic}.`,
    `Language context: ${input.language}.`,
    input.tone ? `Tone: ${input.tone}.` : '',
    `Aspect ratio: ${input.aspectRatio}.`,
    `Scene ${input.sceneNumber} visual: ${input.visualDescription}.`,
    consistency,
    textGuidance,
    'Photorealistic or polished cinematic still suitable for later motion generation.',
    'Avoid fabricated logos, brand marks, or readable paragraphs of fake text.',
  ]
    .filter(Boolean)
    .join(' ');

  const negativePrompt = [
    'blurry',
    'low quality',
    'watermark',
    'logo spam',
    'extra limbs',
    'distorted faces',
    'unreadable text',
    'random captions',
    'collage',
    'border frames',
  ].join(', ');

  return { prompt, negativePrompt };
}
