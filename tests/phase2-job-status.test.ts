import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { AppError } from '../src/core/errors/AppError.js';
import { createJob } from '../src/database/repositories/job.repository.js';
import { createProject } from '../src/database/repositories/project.repository.js';
import { assertJobStatusTransition } from '../src/modules/jobs/job-status.js';
import { jobService } from '../src/modules/jobs/job.service.js';
import { grantProjectOwner, registerTestUser } from './helpers/auth.js';
import { withTempDatabase } from './helpers/db.js';

describe('Phase 2 job status transitions', () => {
  let cleanup: (() => void) | undefined;

  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
  });

  it('enforces allowed transitions and completed progress', async () => {
    const temp = withTempDatabase();
    cleanup = temp.cleanup;

    const owner = await registerTestUser();
    const project = createProject({
      name: 'General',
      pipelineType: 'general',
      platform: 'instagram',
    });
    grantProjectOwner(project.id, owner.userId);
    const job = createJob({
      projectId: project.id,
      title: 'Reel',
      topic: 'Habits',
      pipelineType: 'general',
    });

    assert.throws(
      () => assertJobStatusTransition('pending', 'completed'),
      (error: unknown) => error instanceof AppError && error.code === 'INVALID_JOB_STATUS_TRANSITION',
    );

    let updated = jobService.updateStatus(job.id, owner.userId, 'queued');
    assert.equal(updated.status, 'queued');

    updated = jobService.updateStatus(job.id, owner.userId, 'processing');
    assert.equal(updated.status, 'processing');
    assert.ok(updated.startedAt);

    updated = jobService.updateStatus(job.id, owner.userId, 'completed', { progress: 40 });
    assert.equal(updated.status, 'completed');
    assert.equal(updated.progress, 100);
    assert.ok(updated.completedAt);

    assert.throws(() => jobService.updateStatus(job.id, owner.userId, 'pending'));
  });

  it('allows failed jobs to retry by resetting to pending', async () => {
    const temp = withTempDatabase();
    cleanup = temp.cleanup;

    const owner = await registerTestUser();
    const project = createProject({
      name: 'Custom',
      pipelineType: 'custom',
      platform: 'other',
    });
    grantProjectOwner(project.id, owner.userId);
    const job = createJob({
      projectId: project.id,
      title: 'Custom job',
      topic: 'Topic',
      pipelineType: 'custom',
    });

    jobService.updateStatus(job.id, owner.userId, 'queued');
    jobService.updateStatus(job.id, owner.userId, 'processing');
    jobService.updateStatus(job.id, owner.userId, 'failed', { errorMessage: 'boom' });
    const retried = jobService.updateStatus(job.id, owner.userId, 'pending');
    assert.equal(retried.status, 'pending');
  });
});
