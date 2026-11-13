import type { Request, Response } from 'express';
import { requireAuthenticatedUser } from '../auth/auth.middleware.js';
import { assertJobAccess } from '../auth/authorization.service.js';
import { workflowLogService } from './workflow-log.service.js';

export class WorkflowLogController {
  listByJob(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    const jobId = String(req.params.jobId);
    assertJobAccess(jobId, auth.userId, 'jobs.manage');
    const logs = workflowLogService.listByJob(jobId);
    res.json({ success: true, data: logs });
  }
}

export const workflowLogController = new WorkflowLogController();
