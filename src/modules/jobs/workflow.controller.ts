import type { Request, Response } from 'express';
import { requireAuthenticatedUser } from '../auth/auth.middleware.js';
import { assertJobAccess } from '../auth/authorization.service.js';
import { workflowService } from '../../workflow/services/workflow.service.js';

export class WorkflowController {
  listSteps(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    const jobId = String(req.params.jobId ?? req.params.id);
    assertJobAccess(jobId, auth.userId, 'jobs.manage');
    const steps = workflowService.getSteps(jobId);
    res.json({ success: true, data: steps });
  }

  getWorkflow(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    const jobId = String(req.params.jobId ?? req.params.id);
    assertJobAccess(jobId, auth.userId, 'jobs.manage');
    const workflow = workflowService.getWorkflow(jobId);
    res.json({ success: true, data: workflow });
  }

  retry(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    const jobId = String(req.params.jobId ?? req.params.id);
    assertJobAccess(jobId, auth.userId, 'jobs.manage');
    const job = workflowService.retry(jobId);
    res.json({ success: true, data: job });
  }

  cancel(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    const jobId = String(req.params.jobId ?? req.params.id);
    assertJobAccess(jobId, auth.userId, 'jobs.manage');
    const job = workflowService.cancel(jobId);
    res.json({ success: true, data: job });
  }
}

export const workflowController = new WorkflowController();
