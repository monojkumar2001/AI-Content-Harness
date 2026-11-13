import { z } from 'zod';
import { CONTENT_REVIEW_STATUSES } from '../../database/types.js';

export const listReviewsQuerySchema = z.object({
  projectId: z.string().uuid().optional(),
  jobId: z.string().uuid().optional(),
  status: z.enum(CONTENT_REVIEW_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export const approveReviewSchema = z.object({
  notes: z.string().trim().max(4000).optional(),
  // actorId is ignored — authenticated user identity is used server-side.
  actorId: z.string().trim().min(1).max(200).optional(),
});

export const rejectReviewSchema = z.object({
  notes: z.string().trim().min(1).max(4000),
  actorId: z.string().trim().min(1).max(200).optional(),
});

export const requestRevisionSchema = z.object({
  notes: z.string().trim().min(1).max(4000),
  revisionInstructions: z.string().trim().min(1).max(8000).optional(),
  actorId: z.string().trim().min(1).max(200).optional(),
});
