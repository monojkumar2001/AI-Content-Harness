import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { assetController } from './asset.controller.js';

export const assetRoutes = Router();

assetRoutes.get(
  '/jobs/:jobId/assets',
  requireAuth,
  asyncHandler(async (req, res) => {
    assetController.listByJob(req, res);
  }),
);

assetRoutes.get(
  '/projects/:projectId/assets',
  requireAuth,
  asyncHandler(async (req, res) => {
    assetController.listByProject(req, res);
  }),
);

assetRoutes.get(
  '/assets/:assetId',
  requireAuth,
  asyncHandler(async (req, res) => {
    assetController.getById(req, res);
  }),
);

assetRoutes.get(
  '/assets/:assetId/file',
  requireAuth,
  asyncHandler(async (req, res) => {
    await assetController.getFile(req, res);
  }),
);
