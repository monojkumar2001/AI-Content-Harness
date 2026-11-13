import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { mediaController } from './media.controller.js';

export const mediaRoutes = Router();

mediaRoutes.get(
  '/media/assembly/status',
  requireAuth,
  asyncHandler(async (req, res) => {
    await mediaController.getAssemblyStatus(req, res);
  }),
);

mediaRoutes.get(
  '/media/composition/status',
  requireAuth,
  asyncHandler(async (req, res) => {
    await mediaController.getAssemblyStatus(req, res);
  }),
);

mediaRoutes.get(
  '/jobs/:jobId/composition',
  requireAuth,
  asyncHandler(async (req, res) => {
    mediaController.getCompositionStatus(req, res);
  }),
);
