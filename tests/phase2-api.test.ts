import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { createAsset } from '../src/database/repositories/asset.repository.js';
import { createLog } from '../src/database/repositories/workflow-log.repository.js';
import { fetchAuthed, registerTestUser } from './helpers/auth.js';
import { listen } from './helpers/http.js';
import { withTempDatabase } from './helpers/db.js';

describe('Phase 2 REST API', () => {
  let baseUrl = '';
  let close: (() => Promise<void>) | undefined;
  let cleanupDb: (() => void) | undefined;
  let token = '';

  before(async () => {
    const temp = withTempDatabase();
    cleanupDb = temp.cleanup;
    const server = await listen(createApp());
    baseUrl = server.baseUrl;
    close = server.close;
    const user = await registerTestUser();
    token = user.token;
  });

  after(async () => {
    await close?.();
    cleanupDb?.();
  });

  it('validates project creation and supports CRUD', async () => {
    const unauth = await fetch(`${baseUrl}/api/projects`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'X',
        pipelineType: 'general',
        platform: 'youtube',
      }),
    });
    assert.equal(unauth.status, 401);

    const invalid = await fetchAuthed(baseUrl, '/api/projects', token, {
      method: 'POST',
      body: JSON.stringify({ name: '' }),
    });
    assert.equal(invalid.status, 400);

    const created = await fetchAuthed(baseUrl, '/api/projects', token, {
      method: 'POST',
      body: JSON.stringify({
        name: 'ASMR Channel',
        pipelineType: 'dental_asmr',
        platform: 'youtube',
        settings: { voice: 'soft' },
      }),
    });
    assert.equal(created.status, 201);
    const createdBody = (await created.json()) as { success: boolean; data: { id: string } };
    assert.equal(createdBody.success, true);

    const listed = await fetchAuthed(baseUrl, '/api/projects', token);
    const listedBody = (await listed.json()) as { data: unknown[] };
    assert.ok(listedBody.data.length >= 1);

    const fetched = await fetchAuthed(baseUrl, `/api/projects/${createdBody.data.id}`, token);
    assert.equal(fetched.status, 200);

    const patched = await fetchAuthed(baseUrl, `/api/projects/${createdBody.data.id}`, token, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'archived' }),
    });
    assert.equal(patched.status, 200);
  });

  it('supports job APIs, assets, logs, and not-found/invalid UUID', async () => {
    const projectRes = await fetchAuthed(baseUrl, '/api/projects', token, {
      method: 'POST',
      body: JSON.stringify({
        name: 'General Channel',
        pipelineType: 'general',
        platform: 'instagram',
      }),
    });
    const project = ((await projectRes.json()) as { data: { id: string } }).data;

    const jobRes = await fetchAuthed(baseUrl, '/api/jobs', token, {
      method: 'POST',
      body: JSON.stringify({
        projectId: project.id,
        title: 'Morning tip',
        topic: 'Hydration',
        pipelineType: 'general',
        inputData: { lengthSec: 30 },
      }),
    });
    assert.equal(jobRes.status, 201);
    const job = ((await jobRes.json()) as { data: { id: string; status: string } }).data;
    assert.equal(job.status, 'queued');

    createAsset({
      projectId: project.id,
      jobId: job.id,
      filename: 'clip.png',
      originalFilename: 'clip.png',
      filePath: './storage/assets/clip.png',
      fileType: 'image',
      mimeType: 'image/png',
      fileSize: 10,
    });
    createLog({
      jobId: job.id,
      stepName: 'validate_input',
      level: 'info',
      message: 'ok',
    });

    const assets = await fetchAuthed(baseUrl, `/api/jobs/${job.id}/assets`, token);
    assert.equal(assets.status, 200);
    const logs = await fetchAuthed(baseUrl, `/api/jobs/${job.id}/logs`, token);
    assert.equal(logs.status, 200);

    const badUuid = await fetchAuthed(baseUrl, '/api/jobs/not-a-uuid', token);
    assert.equal(badUuid.status, 400);

    const missingJob = await fetchAuthed(
      baseUrl,
      '/api/jobs/00000000-0000-4000-8000-000000000099',
      token,
    );
    assert.equal(missingJob.status, 404);

    const missingProject = await fetchAuthed(
      baseUrl,
      '/api/projects/00000000-0000-4000-8000-000000000099',
      token,
    );
    assert.equal(missingProject.status, 404);
  });
});
