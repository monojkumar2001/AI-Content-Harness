import { z } from 'zod';

export const scriptDocumentSchema = z.object({
  title: z.string().trim().min(1).max(200),
  hook: z.string().trim().min(1).max(500),
  script: z.string().trim().min(1).max(8000),
  description: z.string().trim().min(1).max(2000),
  hashtags: z.array(z.string().trim().min(1).max(64)).min(1).max(20),
  estimated_duration_seconds: z.number().positive().max(180),
});

export type ScriptDocument = z.infer<typeof scriptDocumentSchema>;

export function parseScriptDocument(raw: unknown): ScriptDocument {
  return scriptDocumentSchema.parse(raw);
}

export const SCRIPT_SCHEMA_DESCRIPTION = `{
  "title": "string",
  "hook": "string",
  "script": "string",
  "description": "string",
  "hashtags": ["string"],
  "estimated_duration_seconds": number
}`;
