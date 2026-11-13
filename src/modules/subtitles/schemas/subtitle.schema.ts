import { z } from 'zod';

export const subtitleFormatSchema = z.enum(['srt', 'vtt']);

export const subtitleGenerateInputSchema = z.object({
  language: z.string().trim().min(2).max(32),
  format: subtitleFormatSchema,
  maxCharsPerCue: z.number().int().min(20).max(200).default(84),
  wordsPerMinute: z.number().positive().max(400).default(160),
  totalDurationSeconds: z.number().positive(),
  scenes: z
    .array(
      z.object({
        sceneNumber: z.number().int().positive(),
        text: z.string().trim().min(1).max(5000),
        durationSeconds: z.number().positive().max(120),
      }),
    )
    .min(1)
    .max(40),
});
