import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { requireAuth } from './auth.middleware.js';
import { authController } from './auth.controller.js';

export const authRoutes = Router();

authRoutes.post(
  '/auth/register',
  asyncHandler(async (req, res) => {
    await authController.register(req, res);
  }),
);

authRoutes.post(
  '/auth/login',
  asyncHandler(async (req, res) => {
    await authController.login(req, res);
  }),
);

authRoutes.post(
  '/auth/logout',
  asyncHandler(async (req, res) => {
    authController.logout(req, res);
  }),
);

authRoutes.get(
  '/auth/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    authController.me(req, res);
  }),
);

authRoutes.post(
  '/auth/legacy/claim-projects',
  requireAuth,
  asyncHandler(async (req, res) => {
    authController.claimLegacy(req, res);
  }),
);
