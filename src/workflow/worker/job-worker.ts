import { env } from '../../config/env.js';
import {
  claimNextQueuedJob,
  recoverInterruptedJobs,
} from '../../database/repositories/job.repository.js';
import { logger } from '../../utils/logger.js';
import { workflowEngine } from '../engine/workflow-engine.js';

export class JobWorker {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private processing = false;

  start(): void {
    if (this.running) {
      return;
    }
    this.running = true;

    const recovered = recoverInterruptedJobs();
    if (recovered > 0) {
      logger.info({ recovered }, 'Re-queued interrupted processing jobs');
    }

    this.timer = setInterval(() => {
      void this.tick();
    }, env.WORKER_POLL_MS);

    logger.info(
      { pollMs: env.WORKER_POLL_MS, concurrency: 1 },
      'Background job worker started',
    );
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    logger.info('Background job worker stopped');
  }

  /** Exposed for tests — processes at most one claimed job. */
  async tick(): Promise<void> {
    if (!this.running || this.processing) {
      return;
    }

    this.processing = true;
    try {
      const job = claimNextQueuedJob();
      if (!job) {
        return;
      }

      logger.info({ jobId: job.id }, 'Worker claimed job');
      await workflowEngine.execute(job.id, { retryDelayMs: 0 });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger.error({ err: message }, 'Worker tick failed');
    } finally {
      this.processing = false;
    }
  }
}

export const jobWorker = new JobWorker();
