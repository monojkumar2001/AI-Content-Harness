import { z } from 'zod';

export const sceneSchema = z.object({
  scene_number: z.number().int().positive(),
  duration_seconds: z.number().positive().max(60),
  narration: z.string().trim().min(1).max(2000),
  visual_description: z.string().trim().min(1).max(2000),
  on_screen_text: z.string().trim().min(1).max(300),
  transition: z.string().trim().min(1).max(100),
});

export const scenePlanSchema = z.object({
  scenes: z.array(sceneSchema).min(1).max(20),
});

export type ScenePlan = z.infer<typeof scenePlanSchema>;

export function parseScenePlan(
  raw: unknown,
  options?: { maxTotalDurationSeconds?: number },
): ScenePlan {
  const plan = scenePlanSchema.parse(raw);

  for (const [index, scene] of plan.scenes.entries()) {
    if (scene.scene_number !== index + 1) {
      throw new Error(
        `Invalid scene numbering at index ${index}: expected ${index + 1}, got ${scene.scene_number}`,
      );
    }
  }

  const total = plan.scenes.reduce((sum, scene) => sum + scene.duration_seconds, 0);
  const maxTotal = options?.maxTotalDurationSeconds ?? 180;
  if (total <= 0 || total > maxTotal) {
    throw new Error(`Total scene duration ${total}s outside allowed range 1-${maxTotal}`);
  }

  return plan;
}

export const SCENE_PLAN_SCHEMA_DESCRIPTION = `{
  "scenes": [
    {
      "scene_number": 1,
      "duration_seconds": 5,
      "narration": "string",
      "visual_description": "string",
      "on_screen_text": "string",
      "transition": "string"
    }
  ]
}`;
