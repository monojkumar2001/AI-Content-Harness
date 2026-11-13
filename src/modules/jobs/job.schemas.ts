import { z } from 'zod';
import { JOB_STATUSES, PIPELINE_TYPES } from '../../database/types.js';

export const createJobSchema = z.object({
  projectId: z.string().uuid(),
  title: z.string().trim().min(1).max(200),
  topic: z.string().trim().min(1).max(4000),
  pipelineType: z.enum(PIPELINE_TYPES),
  inputData: z.record(z.string(), z.unknown()).optional().default({}),
});

export const updateJobSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    topic: z.string().trim().min(1).max(4000).optional(),
    pipelineType: z.enum(PIPELINE_TYPES).optional(),
    inputData: z.record(z.string(), z.unknown()).optional(),
    outputData: z.record(z.string(), z.unknown()).nullable().optional(),
    errorMessage: z.string().trim().max(2000).nullable().optional(),
    progress: z.number().int().min(0).max(100).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field is required',
  });

export const updateJobStatusSchema = z.object({
  status: z.enum(JOB_STATUSES),
  progress: z.number().int().min(0).max(100).optional(),
  errorMessage: z.string().trim().max(2000).nullable().optional(),
  outputData: z.record(z.string(), z.unknown()).nullable().optional(),
});
