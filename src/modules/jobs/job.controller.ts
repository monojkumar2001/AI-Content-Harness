import type { Request, Response } from 'express';
import { requireAuthenticatedUser } from '../auth/auth.middleware.js';
import { createJobSchema, updateJobSchema, updateJobStatusSchema } from './job.schemas.js';
import { jobService } from './job.service.js';

export class JobController {
  create(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    const body = createJobSchema.parse(req.body);
    const job = jobService.create(
      {
        projectId: body.projectId,
        title: body.title,
        topic: body.topic,
        pipelineType: body.pipelineType,
        inputData: body.inputData,
      },
      auth.userId,
    );
    res.status(201).json({ success: true, data: job });
  }

  list(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    res.json({ success: true, data: jobService.listForUser(auth.userId) });
  }

  listByProject(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    const jobs = jobService.listByProject(String(req.params.projectId), auth.userId);
    res.json({ success: true, data: jobs });
  }

  getById(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    const job = jobService.getById(String(req.params.id), auth.userId);
    res.json({ success: true, data: job });
  }

  update(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    const body = updateJobSchema.parse(req.body);
    const job = jobService.update(String(req.params.id), auth.userId, {
      ...(body.title !== undefined ? { title: body.title } : {}),
      ...(body.topic !== undefined ? { topic: body.topic } : {}),
      ...(body.pipelineType !== undefined ? { pipelineType: body.pipelineType } : {}),
      ...(body.inputData !== undefined ? { inputData: body.inputData } : {}),
      ...(body.outputData !== undefined ? { outputData: body.outputData } : {}),
      ...(body.errorMessage !== undefined ? { errorMessage: body.errorMessage } : {}),
      ...(body.progress !== undefined ? { progress: body.progress } : {}),
    });
    res.json({ success: true, data: job });
  }

  updateStatus(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    const body = updateJobStatusSchema.parse(req.body);
    const job = jobService.updateStatus(String(req.params.id), auth.userId, body.status, {
      ...(body.progress !== undefined ? { progress: body.progress } : {}),
      ...(body.errorMessage !== undefined ? { errorMessage: body.errorMessage } : {}),
      ...(body.outputData !== undefined ? { outputData: body.outputData } : {}),
    });
    res.json({ success: true, data: job });
  }

  delete(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    jobService.delete(String(req.params.id), auth.userId);
    res.status(200).json({ success: true, data: null });
  }
}

export const jobController = new JobController();
