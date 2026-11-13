import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { aiController } from './ai.controller.js';

export const aiRoutes = Router();

aiRoutes.get(
  '/ai/providers',
  requireAuth,
  asyncHandler(async (req, res) => {
    aiController.listProviders(req, res);
  }),
);

aiRoutes.get(
  '/ai/status',
  requireAuth,
  asyncHandler(async (req, res) => {
    aiController.getStatus(req, res);
  }),
);

aiRoutes.post(
  '/ai/test',
  requireAuth,
  asyncHandler(async (req, res) => {
    await aiController.test(req, res);
  }),
);
