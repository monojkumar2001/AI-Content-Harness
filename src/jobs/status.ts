import type { JobStatus } from '../core/types.js';

export const ACTIVE_JOB_STATUSES: JobStatus[] = [
  'queued',
  'running',
  'awaiting_approval',
  'exporting',
  'paused',
];

export const TERMINAL_JOB_STATUSES: JobStatus[] = ['completed', 'failed', 'cancelled'];

export function isTerminalStatus(status: JobStatus): boolean {
  return TERMINAL_JOB_STATUSES.includes(status);
}
