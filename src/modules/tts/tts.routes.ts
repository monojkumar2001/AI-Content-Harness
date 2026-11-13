import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { ttsController } from './tts.controller.js';

export const ttsRoutes = Router();

ttsRoutes.get(
  '/tts/providers',
  requireAuth,
  asyncHandler(async (req, res) => {
    ttsController.listProviders(req, res);
  }),
);

ttsRoutes.get(
  '/tts/status',
  requireAuth,
  asyncHandler(async (req, res) => {
    ttsController.getStatus(req, res);
  }),
);
