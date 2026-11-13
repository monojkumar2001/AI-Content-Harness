import { z } from 'zod';

export const imagePromptSchema = z.object({
  sceneId: z.string().min(1),
  prompt: z.string().min(1),
  negativePrompt: z.string().optional(),
});

export const imagePromptListSchema = z.array(imagePromptSchema).min(1);

export const subtitleCueSchema = z.object({
  startSec: z.number().nonnegative(),
  endSec: z.number().positive(),
  text: z.string().min(1),
});

export const subtitleListSchema = z.array(subtitleCueSchema);

export function validateImagePrompts(raw: unknown) {
  return imagePromptListSchema.parse(raw);
}

export function validateSubtitles(raw: unknown) {
  return subtitleListSchema.parse(raw);
}
