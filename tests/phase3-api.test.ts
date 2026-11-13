import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { claimNextQueuedJob, getJobById } from '../src/database/repositories/job.repository.js';
import { workflowEngine } from '../src/workflow/engine/workflow-engine.js';
import { fetchAuthed, registerTestUser } from './helpers/auth.js';
import { listen } from './helpers/http.js';
import { withTempDatabase } from './helpers/db.js';

describe('Phase 3 workflow API', () => {
  let baseUrl = '';
  let close: (() => Promise<void>) | undefined;
  let cleanupDb: (() => void) | undefined;
  let token = '';

  before(async () => {
    cleanupDb = withTempDatabase().cleanup;
    const server = await listen(createApp());
    baseUrl = server.baseUrl;
    close = server.close;
    token = (await registerTestUser()).token;
  });

  after(async () => {
    await close?.();
    cleanupDb?.();
  });

  it('exposes steps/workflow and supports cancel + retry endpoints', async () => {
    const projectRes = await fetchAuthed(baseUrl, '/api/projects', token, {
      method: 'POST',
      body: JSON.stringify({
        name: 'API Workflow',
        pipelineType: 'general',
        platform: 'youtube',
      }),
    });
    const project = ((await projectRes.json()) as { data: { id: string } }).data;

    const failJobRes = await fetchAuthed(baseUrl, '/api/jobs', token, {
      method: 'POST',
      body: JSON.stringify({
        projectId: project.id,
        title: 'Fail via API',
        topic: 'Topic',
        pipelineType: 'general',
        inputData: { forceFail: true },
      }),
    });
    const failJob = ((await failJobRes.json()) as { data: { id: string; status: string } }).data;
    assert.equal(failJob.status, 'queued');

    claimNextQueuedJob();
    await workflowEngine.execute(failJob.id, { retryDelayMs: 0 });
    assert.equal(getJobById(failJob.id)?.status, 'failed');

    const stepsRes = await fetchAuthed(baseUrl, `/api/jobs/${failJob.id}/steps`, token);
    assert.equal(stepsRes.status, 200);
    const stepsBody = (await stepsRes.json()) as { data: unknown[] };
    assert.ok(stepsBody.data.length >= 3);

    const workflowRes = await fetchAuthed(baseUrl, `/api/jobs/${failJob.id}/workflow`, token);
    assert.equal(workflowRes.status, 200);

    await fetchAuthed(baseUrl, `/api/jobs/${failJob.id}`, token, {
      method: 'PATCH',
      body: JSON.stringify({ inputData: { forceFail: false, topic: 'Topic' } }),
    });

    const retryRes = await fetchAuthed(baseUrl, `/api/jobs/${failJob.id}/retry`, token, {
      method: 'POST',
    });
    assert.equal(retryRes.status, 200);
    const retried = ((await retryRes.json()) as { data: { status: string } }).data;
    assert.equal(retried.status, 'queued');

    const cancelTargetRes = await fetchAuthed(baseUrl, '/api/jobs', token, {
      method: 'POST',
      body: JSON.stringify({
        projectId: project.id,
        title: 'Cancel via API',
        topic: 'Topic',
        pipelineType: 'general',
      }),
    });
    const cancelTarget = ((await cancelTargetRes.json()) as { data: { id: string } }).data;
    const cancelRes = await fetchAuthed(baseUrl, `/api/jobs/${cancelTarget.id}/cancel`, token, {
      method: 'POST',
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(getJobById(cancelTarget.id)?.status, 'cancelled');
  });
});
