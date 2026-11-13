import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { reviewController } from './review.controller.js';

export const reviewRoutes = Router();

reviewRoutes.get(
  '/reviews',
  requireAuth,
  asyncHandler(async (req, res) => {
    reviewController.list(req, res);
  }),
);

reviewRoutes.get(
  '/reviews/:reviewId',
  requireAuth,
  asyncHandler(async (req, res) => {
    reviewController.getById(req, res);
  }),
);

reviewRoutes.get(
  '/reviews/:reviewId/history',
  requireAuth,
  asyncHandler(async (req, res) => {
    reviewController.getHistory(req, res);
  }),
);

reviewRoutes.post(
  '/reviews/:reviewId/approve',
  requireAuth,
  asyncHandler(async (req, res) => {
    reviewController.approve(req, res);
  }),
);

reviewRoutes.post(
  '/reviews/:reviewId/reject',
  requireAuth,
  asyncHandler(async (req, res) => {
    reviewController.reject(req, res);
  }),
);

reviewRoutes.post(
  '/reviews/:reviewId/request-revision',
  requireAuth,
  asyncHandler(async (req, res) => {
    reviewController.requestRevision(req, res);
  }),
);

reviewRoutes.get(
  '/jobs/:jobId/review',
  requireAuth,
  asyncHandler(async (req, res) => {
    reviewController.getJobSummary(req, res);
  }),
);
