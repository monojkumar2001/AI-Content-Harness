import { z } from 'zod';
import { PIPELINE_TYPES, PLATFORMS, PROJECT_STATUSES } from '../../database/types.js';

export const createProjectSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).nullable().optional(),
  pipelineType: z.enum(PIPELINE_TYPES),
  platform: z.enum(PLATFORMS),
  settings: z.record(z.string(), z.unknown()).optional().default({}),
  status: z.enum(PROJECT_STATUSES).optional().default('active'),
});

export const updateProjectSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    pipelineType: z.enum(PIPELINE_TYPES).optional(),
    platform: z.enum(PLATFORMS).optional(),
    settings: z.record(z.string(), z.unknown()).optional(),
    status: z.enum(PROJECT_STATUSES).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field is required',
  });
