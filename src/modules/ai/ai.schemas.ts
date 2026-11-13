import { z } from 'zod';

export const aiTestSchema = z.object({
  prompt: z.string().trim().min(1).max(2000),
  systemInstruction: z.string().trim().max(2000).optional(),
});
