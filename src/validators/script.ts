import { z } from 'zod';

export const scriptSceneSchema = z.object({
  id: z.string().min(1),
  narration: z.string().min(1),
  visual: z.string().min(1),
  durationSec: z.number().positive().max(30),
});

export const scriptDocumentSchema = z.object({
  title: z.string().min(1),
  hook: z.string().min(1),
  scenes: z.array(scriptSceneSchema).min(1).max(20),
  cta: z.string().min(1),
  style: z.string().min(1),
});

export type ScriptDocumentParsed = z.infer<typeof scriptDocumentSchema>;

export function validateScript(raw: unknown): ScriptDocumentParsed {
  return scriptDocumentSchema.parse(raw);
}
