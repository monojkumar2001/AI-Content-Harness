import { AppError } from '../../core/errors/AppError.js';
import {
  createJob,
  deleteJob,
  getJobById,
  getJobsByProject,
  updateJob,
  updateJobStatus,
  type CreateJobInput,
  type UpdateJobInput,
} from '../../database/repositories/job.repository.js';
import { listProjectsForUser } from '../../database/repositories/project.repository.js';
import type { JobStatus } from '../../database/types.js';
import { assertUuid } from '../../utils/ids.js';
import { workflowService } from '../../workflow/services/workflow.service.js';
import {
  assertJobAccess,
  assertProjectPermission,
} from '../auth/authorization.service.js';
import { assertJobStatusTransition } from './job-status.js';
import { serializeJob } from './job.serializer.js';

export { serializeJob } from './job.serializer.js';

export class JobService {
  create(input: CreateJobInput, userId: string) {
    assertProjectPermission(input.projectId, userId, 'jobs.manage');
    const created = createJob(input);
    return workflowService.enqueue(created.id);
  }

  listForUser(userId: string) {
    const projects = listProjectsForUser(userId);
    const jobs = projects.flatMap((project) => getJobsByProject(project.id));
    return jobs
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map(serializeJob);
  }

  listByProject(projectId: string, userId: string) {
    assertProjectPermission(projectId, userId, 'jobs.manage');
    return getJobsByProject(projectId).map(serializeJob);
  }

  getById(id: string, userId: string) {
    assertJobAccess(id, userId, 'jobs.manage');
    const job = getJobById(id);
    if (!job) {
      throw new AppError(404, 'Job not found', { code: 'JOB_NOT_FOUND' });
    }
    return serializeJob(job);
  }

  update(id: string, userId: string, input: UpdateJobInput) {
    assertJobAccess(id, userId, 'jobs.manage');
    const updated = updateJob(id, input);
    if (!updated) {
      throw new AppError(404, 'Job not found', { code: 'JOB_NOT_FOUND' });
    }
    return serializeJob(updated);
  }

  updateStatus(
    id: string,
    userId: string,
    status: JobStatus,
    options?: {
      progress?: number;
      errorMessage?: string | null;
      outputData?: Record<string, unknown> | null;
    },
  ) {
    assertJobAccess(id, userId, 'jobs.manage');
    const current = getJobById(id);
    if (!current) {
      throw new AppError(404, 'Job not found', { code: 'JOB_NOT_FOUND' });
    }

    assertJobStatusTransition(current.status, status);

    if (status === 'queued') {
      return workflowService.enqueue(id);
    }

    const updated = updateJobStatus(id, status, options);
    if (!updated) {
      throw new AppError(404, 'Job not found', { code: 'JOB_NOT_FOUND' });
    }
    return serializeJob(updated);
  }

  delete(id: string, userId: string) {
    assertJobAccess(id, userId, 'jobs.manage');
    const deleted = deleteJob(id);
    if (!deleted) {
      throw new AppError(404, 'Job not found', { code: 'JOB_NOT_FOUND' });
    }
  }
}

export const jobService = new JobService();
