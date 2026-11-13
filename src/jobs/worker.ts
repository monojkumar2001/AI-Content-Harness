import { env } from '../config/env.js';
import { orchestrator } from '../core/orchestrator.js';
import { claimNextQueuedJob, recoverInterruptedJobs } from '../database/repositories.js';
import { logger } from '../logger.js';

let timer: NodeJS.Timeout | null = null;
let running = false;
let processing = false;

export function startWorker(): void {
  if (running) {
    return;
  }
  running = true;
  const recovered = recoverInterruptedJobs();
  if (recovered > 0) {
    logger.info({ recovered }, 'Recovered interrupted jobs as paused');
  }

  timer = setInterval(() => {
    void tick();
  }, env.WORKER_POLL_MS);

  logger.info({ pollMs: env.WORKER_POLL_MS }, 'Job worker started');
}

export function stopWorker(): void {
  running = false;
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

async function tick(): Promise<void> {
  if (!running || processing) {
    return;
  }
  processing = true;
  try {
    const job = claimNextQueuedJob();
    if (!job) {
      return;
    }
    logger.info({ jobId: job.id }, 'Worker claimed job');
    await orchestrator.processJob(job.id);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error({ err: message }, 'Worker tick failed');
  } finally {
    processing = false;
  }
}
