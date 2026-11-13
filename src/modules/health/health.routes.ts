import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { healthController } from './health.controller.js';

export const healthRoutes = Router();

healthRoutes.get(
  '/health',
  asyncHandler(async (req, res) => {
    await healthController.getHealth(req, res);
  }),
);
