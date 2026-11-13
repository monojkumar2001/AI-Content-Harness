import type { VideoAspectRatio } from '../../providers/video/types/video.types.js';

export interface SceneVideoPromptInput {
  topic: string;
  targetPlatform: string;
  language: string;
  tone?: string;
  aspectRatio: VideoAspectRatio;
  durationSeconds: number;
  sceneNumber: number;
  visualDescription: string;
  onScreenText?: string;
  narration?: string;
  motionHint?: string;
  previousMotionHints?: string[];
}

export function generalVideoPrompt(input: SceneVideoPromptInput): {
  prompt: string;
  negativePrompt: string;
} {
  const continuity =
    input.previousMotionHints && input.previousMotionHints.length > 0
      ? `Keep motion language consistent with earlier clips: ${input.previousMotionHints.slice(0, 3).join('; ')}.`
      : 'Keep character, wardrobe, lighting, and environment consistent with the source image.';

  const motion =
    input.motionHint?.trim() ||
    'Subtle cinematic motion: gentle camera push-in or slow lateral drift; natural subject movement only.';

  const prompt = [
    `Animate the provided source image into a short ${input.durationSeconds}s vertical clip for ${input.targetPlatform}.`,
    `Topic: ${input.topic}. Language context: ${input.language}.`,
    input.tone ? `Tone: ${input.tone}.` : '',
    `Aspect ratio: ${input.aspectRatio}. Duration: ${input.durationSeconds} seconds.`,
    `Scene ${input.sceneNumber} visual basis: ${input.visualDescription}.`,
    motion,
    continuity,
    'Do not invent unrelated objects, sudden scene cuts, or location changes.',
    'Preserve composition from the source image as the first frame.',
    'No voiceover, dialogue, captions burn-in, watermarks, or background music.',
    input.onScreenText
      ? `If any text appears, keep it minimal and aligned with: "${input.onScreenText}".`
      : 'Avoid random on-screen text artifacts.',
  ]
    .filter(Boolean)
    .join(' ');

  const negativePrompt = [
    'scene change',
    'jump cut',
    'unrelated objects',
    'morphing faces',
    'extra limbs',
    'watermark',
    'logo spam',
    'burned-in captions',
    'voiceover',
    'background music',
    'flicker',
    'low quality',
  ].join(', ');

  return { prompt, negativePrompt };
}
