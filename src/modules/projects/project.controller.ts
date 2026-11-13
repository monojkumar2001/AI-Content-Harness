import type { Request, Response } from 'express';
import { requireAuthenticatedUser } from '../auth/auth.middleware.js';
import { createProjectSchema, updateProjectSchema } from './project.schemas.js';
import { projectService } from './project.service.js';

export class ProjectController {
  create(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    const body = createProjectSchema.parse(req.body);
    const project = projectService.create({
      name: body.name,
      description: body.description ?? null,
      pipelineType: body.pipelineType,
      platform: body.platform,
      settings: body.settings,
      status: body.status,
      ownerUserId: auth.userId,
    });
    res.status(201).json({ success: true, data: project });
  }

  list(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    res.json({ success: true, data: projectService.listForUser(auth.userId) });
  }

  getById(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    const project = projectService.getByIdForUser(String(req.params.id), auth.userId);
    res.json({ success: true, data: project });
  }

  update(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    const body = updateProjectSchema.parse(req.body);
    const project = projectService.updateForUser(String(req.params.id), auth.userId, {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.description !== undefined ? { description: body.description } : {}),
      ...(body.pipelineType !== undefined ? { pipelineType: body.pipelineType } : {}),
      ...(body.platform !== undefined ? { platform: body.platform } : {}),
      ...(body.settings !== undefined ? { settings: body.settings } : {}),
      ...(body.status !== undefined ? { status: body.status } : {}),
    });
    res.json({ success: true, data: project });
  }

  delete(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    projectService.deleteForUser(String(req.params.id), auth.userId);
    res.status(200).json({ success: true, data: null });
  }

  listMembers(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    const data = projectService.listMembers(String(req.params.id), auth.userId);
    res.json({ success: true, data });
  }

  addMember(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    const data = projectService.addMember(String(req.params.id), auth.userId, req.body);
    res.status(201).json({ success: true, data });
  }

  updateMember(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    const data = projectService.updateMember(
      String(req.params.id),
      auth.userId,
      String(req.params.userId),
      req.body,
    );
    res.json({ success: true, data });
  }

  removeMember(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    projectService.removeMember(
      String(req.params.id),
      auth.userId,
      String(req.params.userId),
    );
    res.json({ success: true, data: null });
  }
}

export const projectController = new ProjectController();
