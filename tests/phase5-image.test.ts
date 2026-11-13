import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { getAssetsByJob } from '../src/database/repositories/asset.repository.js';
import {
  claimNextQueuedJob,
  createJob,
  getJobById,
  updateJobStatus,
} from '../src/database/repositories/job.repository.js';
import {
  getJobStepsByJob,
  updateJobStep,
} from '../src/database/repositories/job-step.repository.js';
import { createProject } from '../src/database/repositories/project.repository.js';
import { ImageProviderError } from '../src/providers/image/errors/image-provider.error.js';
import { MockImageProvider } from '../src/providers/image/providers/mock-image.provider.js';
import { OpenAiImageProvider } from '../src/providers/image/providers/openai-image.provider.js';
import {
  parseImageGenerateRequest,
  resolveImageDimensions,
} from '../src/providers/image/schemas/image-request.schema.js';
import { imageProviderService } from '../src/providers/image/services/image-provider.service.js';
import {
  buildUniqueImageFilename,
  imageAssetsDir,
  writeImageAssetFile,
} from '../src/providers/image/storage/image-storage.js';
import { validateImageBytes } from '../src/providers/image/validation/image-file.js';
import { storageRoot } from '../src/storage/paths.js';
import { workflowEngine } from '../src/workflow/engine/workflow-engine.js';
import { workflowService } from '../src/workflow/services/workflow.service.js';
import { listen } from './helpers/http.js';
import { withTempDatabase } from './helpers/db.js';

describe('Phase 5 image generation', () => {
  let cleanup: (() => void) | undefined;
  const createdProjectDirs: string[] = [];

  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
    imageProviderService.resetProviderForTests();
    for (const dir of createdProjectDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function trackProjectDir(projectId: string): void {
    createdProjectDirs.push(path.join(storageRoot(), projectId));
  }

  it('selects mock image provider by default and generates valid PNG bytes', async () => {
    const provider = imageProviderService.getProvider();
    assert.equal(provider.id, 'mock');

    const result = await imageProviderService.generateImage({
      prompt: 'A calm product hero still for shorts',
      aspectRatio: '9:16',
    });
    assert.equal(result.provider, 'mock');
    assert.ok(result.bytes.length > 0);
    const validated = validateImageBytes(result.bytes);
    assert.equal(validated.format, 'png');
    assert.equal(result.width, 1024);
    assert.equal(result.height, 1536);
  });

  it('validates image requests and dimension defaults', () => {
    assert.throws(() => parseImageGenerateRequest({ prompt: '' }));
    const dims = resolveImageDimensions({ defaultAspectRatio: '9:16' });
    assert.equal(dims.aspectRatio, '9:16');
    assert.equal(dims.width, 1024);
    assert.equal(dims.height, 1536);
  });

  it('fails clearly when openai image provider lacks an API key', () => {
    assert.throws(
      () => new OpenAiImageProvider({ apiKey: '' }),
      (error: unknown) =>
        error instanceof ImageProviderError && error.code === 'CONFIG',
    );
  });

  it('normalizes timeout, rate-limit, and auth errors from mock image provider', async () => {
    const provider = new MockImageProvider();
    await assert.rejects(
      () => provider.generateImage({ prompt: '__FORCE_TIMEOUT__' }),
      (error: unknown) => error instanceof ImageProviderError && error.code === 'TIMEOUT',
    );
    await assert.rejects(
      () => provider.generateImage({ prompt: '__FORCE_RATE_LIMIT__' }),
      (error: unknown) => error instanceof ImageProviderError && error.code === 'RATE_LIMIT',
    );
    await assert.rejects(
      () => provider.generateImage({ prompt: '__FORCE_AUTH__' }),
      (error: unknown) =>
        error instanceof ImageProviderError && error.code === 'AUTH' && error.retryable === false,
    );
  });

  it('rejects invalid image signatures and oversized payloads', () => {
    assert.throws(
      () => validateImageBytes(Buffer.from('hello')),
      (error: unknown) => error instanceof ImageProviderError && error.code === 'INVALID_IMAGE',
    );
    assert.throws(
      () =>
        validateImageBytes(Buffer.alloc(100), {
          maxBytes: 10,
        }),
      (error: unknown) => error instanceof ImageProviderError && error.code === 'INVALID_IMAGE',
    );
  });

  it('writes unique filenames under project/job image storage without overwrite', async () => {
    cleanup = withTempDatabase().cleanup;
    const project = createProject({
      name: 'Image Storage',
      pipelineType: 'general',
      platform: 'youtube',
    });
    const job = createJob({
      projectId: project.id,
      title: 'Storage',
      topic: 'Storage',
      pipelineType: 'general',
    });
    trackProjectDir(project.id);

    const a = buildUniqueImageFilename(1, 'png');
    const b = buildUniqueImageFilename(1, 'png');
    assert.notEqual(a, b);

    const png = await imageProviderService.generateImage({ prompt: 'tiny' });
    const first = await writeImageAssetFile({
      projectId: project.id,
      jobId: job.id,
      filename: a,
      bytes: png.bytes,
    });
    assert.equal(existsSync(first.absolutePath), true);

    await assert.rejects(
      () =>
        writeImageAssetFile({
          projectId: project.id,
          jobId: job.id,
          filename: a,
          bytes: png.bytes,
        }),
      (error: unknown) => error instanceof ImageProviderError && error.code === 'STORAGE',
    );

    await assert.rejects(
      () =>
        writeImageAssetFile({
          projectId: project.id,
          jobId: job.id,
          filename: '../escape.png',
          bytes: png.bytes,
        }),
      (error: unknown) => error instanceof ImageProviderError && error.code === 'STORAGE',
    );

    assert.throws(
      () => imageAssetsDir('not-a-uuid', job.id),
      (error: unknown) => error instanceof ImageProviderError && error.code === 'STORAGE',
    );
  });

  it('runs scene image workflow, persists assets, and skips regeneration on resume', async () => {
    cleanup = withTempDatabase().cleanup;
    const project = createProject({
      name: 'Image Workflow',
      pipelineType: 'general',
      platform: 'instagram',
      settings: { tone: 'energetic', language: 'en', aspectRatio: '9:16' },
    });
    const job = createJob({
      projectId: project.id,
      title: 'Scene images',
      topic: 'Hydration',
      pipelineType: 'general',
      inputData: { topic: 'Hydration' },
    });
    trackProjectDir(project.id);

    workflowService.enqueue(job.id);
    claimNextQueuedJob();
    await workflowEngine.execute(job.id, { retryDelayMs: 0 });

    const completed = getJobById(job.id);
    assert.equal(completed?.status, 'completed');

    const imageStep = getJobStepsByJob(job.id).find(
      (step) => step.step_name === 'generate_scene_images',
    );
    assert.ok(imageStep?.output_data?.includes('"provider":"mock"'));
    assert.ok(imageStep?.output_data?.includes('imageCount'));

    const assets = getAssetsByJob(job.id).filter((asset) => asset.file_type === 'image');
    assert.ok(assets.length >= 1);
    assert.ok(assets.every((asset) => asset.metadata?.includes('"sceneNumber"')));
    assert.ok(assets.every((asset) => !asset.metadata?.toLowerCase().includes('api_key')));

    for (const asset of assets) {
      const absolute = path.join(storageRoot(), asset.file_path);
      assert.equal(existsSync(absolute), true);
      const bytes = readFileSync(absolute);
      assert.equal(validateImageBytes(bytes).format, 'png');
    }

    const assetIdsBefore = assets.map((a) => a.id).sort();
    const filenamesBefore = assets.map((a) => a.filename).sort();

    // Force image step to re-run while keeping completed assets on disk.
    assert.ok(imageStep);
    updateJobStep(imageStep.id, {
      status: 'pending',
      attempts: 0,
      completedAt: null,
      errorMessage: null,
      outputData: null,
    });
    updateJobStatus(job.id, 'processing', { progress: 50, errorMessage: null });

    await workflowEngine.execute(job.id, { retryDelayMs: 0 });

    const assetsAfter = getAssetsByJob(job.id).filter((asset) => asset.file_type === 'image');
    assert.deepEqual(
      assetsAfter.map((a) => a.id).sort(),
      assetIdsBefore,
    );
    assert.deepEqual(
      assetsAfter.map((a) => a.filename).sort(),
      filenamesBefore,
    );

    const imageStepAfter = getJobStepsByJob(job.id).find(
      (step) => step.step_name === 'generate_scene_images',
    );
    assert.ok(imageStepAfter?.output_data?.includes('"reused":true'));
  });

  it('retries retryable image errors up to IMAGE_MAX_RETRIES and not auth errors', async () => {
    let calls = 0;
    imageProviderService.setProviderForTests({
      id: 'mock',
      model: 'mock-image-v1',
      getInfo: () => ({
        id: 'mock',
        label: 'mock',
        configured: true,
        requiresApiKey: false,
        defaultModel: 'mock-image-v1',
      }),
      async generateImage(request) {
        calls += 1;
        if (request.prompt.includes('auth')) {
          throw new ImageProviderError('AUTH', 'nope', { retryable: false, provider: 'mock' });
        }
        if (calls < env.IMAGE_MAX_RETRIES) {
          throw new ImageProviderError('RATE_LIMIT', 'slow down', {
            retryable: true,
            provider: 'mock',
          });
        }
        return new MockImageProvider().generateImage(request);
      },
    });

    const ok = await imageProviderService.generateImage({
      prompt: 'eventually works',
      requestId: 'retry-ok-1',
    });
    assert.equal(ok.provider, 'mock');
    assert.equal(calls, env.IMAGE_MAX_RETRIES);

    calls = 0;
    await assert.rejects(
      () => imageProviderService.generateImage({ prompt: 'auth fail' }),
      (error: unknown) => error instanceof ImageProviderError && error.code === 'AUTH',
    );
    assert.equal(calls, 1);
  });

  it('exposes asset metadata and file endpoints without leaking secrets', async () => {
    cleanup = withTempDatabase().cleanup;
    const { fetchAuthed, grantProjectOwner, registerTestUser } = await import('./helpers/auth.js');
    const user = await registerTestUser();
    const project = createProject({
      name: 'Asset API',
      pipelineType: 'general',
      platform: 'youtube',
      ownerUserId: user.userId,
    });
    grantProjectOwner(project.id, user.userId);
    const job = createJob({
      projectId: project.id,
      title: 'Assets',
      topic: 'Enamel',
      pipelineType: 'general',
      inputData: { topic: 'Enamel' },
    });
    trackProjectDir(project.id);

    workflowService.enqueue(job.id);
    claimNextQueuedJob();
    await workflowEngine.execute(job.id, { retryDelayMs: 0 });

    const asset = getAssetsByJob(job.id)[0];
    assert.ok(asset);

    const server = await listen(createApp());
    try {
      const meta = await fetchAuthed(server.baseUrl, `/api/assets/${asset.id}`, user.token).then(
        (r) => r.json(),
      );
      assert.equal((meta as { success: boolean }).success, true);
      const body = JSON.stringify(meta);
      assert.equal(body.includes('sk-'), false);
      assert.equal(body.toLowerCase().includes('api_key'), false);

      const file = await fetchAuthed(server.baseUrl, `/api/assets/${asset.id}/file`, user.token);
      assert.equal(file.status, 200);
      assert.ok((file.headers.get('content-type') ?? '').startsWith('image/'));
      const buf = Buffer.from(await file.arrayBuffer());
      assert.equal(validateImageBytes(buf).format, 'png');
    } finally {
      await server.close();
    }
  });

  it('avoids duplicate image generation for identical requestId in-process', async () => {
    let calls = 0;
    imageProviderService.setProviderForTests({
      id: 'mock',
      model: 'mock-image-v1',
      getInfo: () => ({
        id: 'mock',
        label: 'mock',
        configured: true,
        requiresApiKey: false,
        defaultModel: 'mock-image-v1',
      }),
      async generateImage(request) {
        calls += 1;
        return new MockImageProvider().generateImage(request);
      },
    });

    const first = await imageProviderService.generateImage({
      prompt: 'idempotent',
      requestId: 'same-req',
    });
    const second = await imageProviderService.generateImage({
      prompt: 'idempotent',
      requestId: 'same-req',
    });
    assert.equal(calls, 1);
    assert.equal(first.bytes.equals(second.bytes), true);
  });
});
