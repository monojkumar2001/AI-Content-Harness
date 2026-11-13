import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { workflowLogController } from './workflow-log.controller.js';

export const workflowLogRoutes = Router();

workflowLogRoutes.get(
  '/jobs/:jobId/logs',
  requireAuth,
  asyncHandler(async (req, res) => {
    workflowLogController.listByJob(req, res);
  }),
);
