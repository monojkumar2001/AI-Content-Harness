import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { musicController } from './music.controller.js';

export const musicRoutes = Router();

musicRoutes.post(
  '/audio/music',
  requireAuth,
  asyncHandler(async (req, res) => {
    await musicController.assign(req, res);
  }),
);
