import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { jobController } from './job.controller.js';
import { workflowController } from './workflow.controller.js';

export const jobRoutes = Router();

jobRoutes.post(
  '/jobs',
  requireAuth,
  asyncHandler(async (req, res) => {
    jobController.create(req, res);
  }),
);

jobRoutes.get(
  '/jobs',
  requireAuth,
  asyncHandler(async (req, res) => {
    jobController.list(req, res);
  }),
);

jobRoutes.get(
  '/jobs/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    jobController.getById(req, res);
  }),
);

jobRoutes.get(
  '/projects/:projectId/jobs',
  requireAuth,
  asyncHandler(async (req, res) => {
    jobController.listByProject(req, res);
  }),
);

jobRoutes.patch(
  '/jobs/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    jobController.update(req, res);
  }),
);

jobRoutes.patch(
  '/jobs/:id/status',
  requireAuth,
  asyncHandler(async (req, res) => {
    jobController.updateStatus(req, res);
  }),
);

jobRoutes.delete(
  '/jobs/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    jobController.delete(req, res);
  }),
);

jobRoutes.get(
  '/jobs/:jobId/steps',
  requireAuth,
  asyncHandler(async (req, res) => {
    workflowController.listSteps(req, res);
  }),
);

jobRoutes.get(
  '/jobs/:jobId/workflow',
  requireAuth,
  asyncHandler(async (req, res) => {
    workflowController.getWorkflow(req, res);
  }),
);

jobRoutes.post(
  '/jobs/:jobId/retry',
  requireAuth,
  asyncHandler(async (req, res) => {
    workflowController.retry(req, res);
  }),
);

jobRoutes.post(
  '/jobs/:jobId/cancel',
  requireAuth,
  asyncHandler(async (req, res) => {
    workflowController.cancel(req, res);
  }),
);
