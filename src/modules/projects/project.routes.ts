import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { projectController } from './project.controller.js';

export const projectRoutes = Router();

projectRoutes.post(
  '/projects',
  requireAuth,
  asyncHandler(async (req, res) => {
    projectController.create(req, res);
  }),
);

projectRoutes.get(
  '/projects',
  requireAuth,
  asyncHandler(async (req, res) => {
    projectController.list(req, res);
  }),
);

projectRoutes.get(
  '/projects/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    projectController.getById(req, res);
  }),
);

projectRoutes.patch(
  '/projects/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    projectController.update(req, res);
  }),
);

projectRoutes.delete(
  '/projects/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    projectController.delete(req, res);
  }),
);

projectRoutes.get(
  '/projects/:id/members',
  requireAuth,
  asyncHandler(async (req, res) => {
    projectController.listMembers(req, res);
  }),
);

projectRoutes.post(
  '/projects/:id/members',
  requireAuth,
  asyncHandler(async (req, res) => {
    projectController.addMember(req, res);
  }),
);

projectRoutes.patch(
  '/projects/:id/members/:userId',
  requireAuth,
  asyncHandler(async (req, res) => {
    projectController.updateMember(req, res);
  }),
);

projectRoutes.delete(
  '/projects/:id/members/:userId',
  requireAuth,
  asyncHandler(async (req, res) => {
    projectController.removeMember(req, res);
  }),
);
