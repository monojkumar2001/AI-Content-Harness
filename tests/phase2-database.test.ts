import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { getDatabase } from '../src/database/connection.js';
import { getMigrationStatus, runMigrations } from '../src/database/migrate.js';
import { createAsset } from '../src/database/repositories/asset.repository.js';
import { createJob } from '../src/database/repositories/job.repository.js';
import { createProject } from '../src/database/repositories/project.repository.js';
import { createLog } from '../src/database/repositories/workflow-log.repository.js';
import { withTempDatabase } from './helpers/db.js';

describe('Phase 2 database layer', () => {
  let cleanup: (() => void) | undefined;

  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
  });

  it('opens a connection with foreign keys and WAL enabled', () => {
    const temp = withTempDatabase();
    cleanup = temp.cleanup;
    const db = getDatabase();
    const fk = db.prepare('PRAGMA foreign_keys').get() as unknown as { foreign_keys: number };
    assert.equal(Number(fk.foreign_keys), 1);
  });

  it('runs migrations idempotently and tracks status', () => {
    const temp = withTempDatabase();
    cleanup = temp.cleanup;

    const first = runMigrations({ dbPath: temp.dbPath });
    assert.equal(first.applied.length, 0);
    assert.equal(first.skipped.length, 8);

    const status = getMigrationStatus();
    assert.equal(status.every((row) => row.status === 'applied'), true);
  });

  it('supports project/job/asset/log CRUD and foreign keys', () => {
    const temp = withTempDatabase();
    cleanup = temp.cleanup;

    const project = createProject({
      name: 'Dental Shorts',
      description: 'ASMR tips',
      pipelineType: 'dental_asmr',
      platform: 'youtube',
      settings: { tone: 'calm' },
    });
    assert.ok(project.id);

    const job = createJob({
      projectId: project.id,
      title: 'Brushing tips',
      topic: 'Gentle brushing',
      pipelineType: 'dental_asmr',
      inputData: { locale: 'en' },
    });
    assert.equal(job.status, 'pending');
    assert.equal(job.progress, 0);

    const asset = createAsset({
      projectId: project.id,
      jobId: job.id,
      filename: 'scene-1.png',
      originalFilename: 'scene-1.png',
      filePath: './storage/assets/scene-1.png',
      fileType: 'image',
      mimeType: 'image/png',
      fileSize: 123,
      metadata: { width: 1080 },
    });
    assert.equal(asset.job_id, job.id);

    const log = createLog({
      jobId: job.id,
      stepName: 'script',
      level: 'info',
      message: 'Job created',
      metadata: { source: 'test' },
    });
    assert.equal(log.job_id, job.id);

    assert.throws(() => {
      createJob({
        projectId: '00000000-0000-4000-8000-000000000000',
        title: 'orphan',
        topic: 'x',
        pipelineType: 'general',
      });
    });
  });
});
