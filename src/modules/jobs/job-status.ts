import { AppError } from '../../core/errors/AppError.js';
import type { JobStatus } from '../../database/types.js';

const ALLOWED_TRANSITIONS: Record<JobStatus, readonly JobStatus[]> = {
  pending: ['queued', 'cancelled'],
  queued: ['processing', 'cancelled'],
  processing: ['completed', 'failed', 'cancelled'],
  failed: ['pending'],
  completed: [],
  cancelled: [],
};

export function assertJobStatusTransition(from: JobStatus, to: JobStatus): void {
  if (from === to) {
    return;
  }

  const allowed = ALLOWED_TRANSITIONS[from];
  if (!allowed.includes(to)) {
    throw new AppError(409, `Invalid job status transition: ${from} -> ${to}`, {
      code: 'INVALID_JOB_STATUS_TRANSITION',
      details: { from, to, allowed: [...allowed] },
    });
  }
}

export function canRetryJob(status: JobStatus): boolean {
  return status === 'failed';
}
