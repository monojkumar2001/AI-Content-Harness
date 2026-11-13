import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { AiProviderError } from '../src/providers/ai/errors/ai-provider.error.js';
import { MockAiProvider } from '../src/providers/ai/providers/mock.provider.js';
import { OpenAiProvider } from '../src/providers/ai/providers/openai.provider.js';
import {
  parseScriptDocument,
  SCRIPT_SCHEMA_DESCRIPTION,
} from '../src/providers/ai/schemas/script.schema.js';
import { parseScenePlan } from '../src/providers/ai/schemas/scene-plan.schema.js';
import { aiProviderService } from '../src/providers/ai/services/ai-provider.service.js';
import { createApp } from '../src/app.js';
import { createJob, claimNextQueuedJob, getJobById } from '../src/database/repositories/job.repository.js';
import { getJobStepsByJob } from '../src/database/repositories/job-step.repository.js';
import { createProject } from '../src/database/repositories/project.repository.js';
import { workflowEngine } from '../src/workflow/engine/workflow-engine.js';
import { workflowService } from '../src/workflow/services/workflow.service.js';
import { resetAiTestRateLimitForTests } from '../src/modules/ai/ai.rate-limit.js';
import { listen } from './helpers/http.js';
import { withTempDatabase } from './helpers/db.js';

describe('Phase 4 AI provider layer', () => {
  let cleanup: (() => void) | undefined;

  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
    aiProviderService.resetProviderForTests();
    resetAiTestRateLimitForTests();
  });

  it('selects mock provider by default and generates text/structured output', async () => {
    const provider = aiProviderService.getProvider();
    assert.equal(provider.id, 'mock');

    const text = await aiProviderService.generateText({ prompt: 'topic: brushing' });
    assert.equal(text.provider, 'mock');
    assert.ok(text.text.length > 0);
    assert.ok((text.usage.totalTokens ?? 0) > 0);

    const script = await aiProviderService.generateStructuredOutput({
      prompt: 'Create script JSON. topic: enamel care\nschema includes "hashtags"',
      schemaName: 'script',
      schemaDescription: SCRIPT_SCHEMA_DESCRIPTION,
      parse: parseScriptDocument,
    });
    assert.equal(script.validationStatus, 'valid');
    assert.ok(script.data.title.length > 0);
    assert.ok(Array.isArray(script.data.hashtags));
  });

  it('repairs invalid JSON once via mock provider', async () => {
    const provider = new MockAiProvider();
    const result = await provider.generateStructuredOutput({
      prompt: 'topic: repair test __INVALID_JSON__ schema named "script" "hashtags"',
      schemaName: 'script',
      schemaDescription: SCRIPT_SCHEMA_DESCRIPTION,
      parse: parseScriptDocument,
    });
    assert.equal(result.validationStatus, 'repaired');
    assert.equal(result.data.title, 'Repaired Title');
  });

  it('validates structured schemas and rejects bad scene plans', () => {
    const script = parseScriptDocument({
      title: 'A',
      hook: 'B',
      script: 'C',
      description: 'D',
      hashtags: ['#a'],
      estimated_duration_seconds: 20,
    });
    assert.equal(script.title, 'A');

    assert.throws(() =>
      parseScenePlan({
        scenes: [
          {
            scene_number: 2,
            duration_seconds: 5,
            narration: 'x',
            visual_description: 'y',
            on_screen_text: 'z',
            transition: 'cut',
          },
        ],
      }),
    );
  });

  it('fails clearly when openai is constructed without an API key', () => {
    assert.throws(
      () => new OpenAiProvider({ apiKey: '' }),
      (error: unknown) =>
        error instanceof AiProviderError && error.code === 'CONFIG',
    );
  });

  it('normalizes timeout and rate-limit errors from mock provider', async () => {
    const provider = new MockAiProvider();
    await assert.rejects(
      () => provider.generateText({ prompt: '__FORCE_TIMEOUT__' }),
      (error: unknown) => error instanceof AiProviderError && error.code === 'TIMEOUT',
    );
    await assert.rejects(
      () => provider.generateText({ prompt: '__FORCE_RATE_LIMIT__' }),
      (error: unknown) => error instanceof AiProviderError && error.code === 'RATE_LIMIT',
    );
    await assert.rejects(
      () => provider.generateText({ prompt: '__FORCE_AUTH__' }),
      (error: unknown) =>
        error instanceof AiProviderError && error.code === 'AUTH' && error.retryable === false,
    );
  });

  it('runs script and scene plan workflow steps with persisted AI metadata', async () => {
    cleanup = withTempDatabase().cleanup;
    const project = createProject({
      name: 'AI General',
      pipelineType: 'general',
      platform: 'youtube',
      settings: { tone: 'energetic', language: 'en' },
    });
    const job = createJob({
      projectId: project.id,
      title: 'Hydration tips',
      topic: 'Hydration',
      pipelineType: 'general',
      inputData: { topic: 'Hydration' },
    });

    workflowService.enqueue(job.id);
    claimNextQueuedJob();
    await workflowEngine.execute(job.id, { retryDelayMs: 0 });

    const completed = getJobById(job.id);
    assert.equal(completed?.status, 'completed');

    const scriptStep = getJobStepsByJob(job.id).find(
      (step) => step.step_name === 'generate_script_mock',
    );
    assert.ok(scriptStep?.output_data?.includes('"provider":"mock"'));
    assert.ok(scriptStep?.output_data?.includes('Hydration'));
    assert.ok(scriptStep?.output_data?.includes('inputTokens'));

    const sceneStep = getJobStepsByJob(job.id).find(
      (step) => step.step_name === 'generate_scene_plan_mock',
    );
    assert.ok(sceneStep?.output_data?.includes('visual_description'));
  });

  it('does not re-call AI for completed steps on resume', async () => {
    cleanup = withTempDatabase().cleanup;
    const project = createProject({
      name: 'Resume AI',
      pipelineType: 'general',
      platform: 'instagram',
    });
    const job = createJob({
      projectId: project.id,
      title: 'Resume',
      topic: 'Sleep',
      pipelineType: 'general',
    });
    workflowService.enqueue(job.id);
    claimNextQueuedJob();
    await workflowEngine.execute(job.id, { retryDelayMs: 0 });

    const before = getJobStepsByJob(job.id).find((s) => s.step_name === 'generate_script_mock');
    assert.ok(before?.completed_at);

    // Re-run engine; completed steps skipped so completed_at remains unchanged.
    await workflowEngine.execute(job.id, { retryDelayMs: 0 });
    const after = getJobStepsByJob(job.id).find((s) => s.step_name === 'generate_script_mock');
    assert.equal(after?.completed_at, before?.completed_at);
  });

  it('exposes AI provider APIs without leaking secrets', async () => {
    cleanup = withTempDatabase().cleanup;
    const { fetchAuthed, registerTestUser } = await import('./helpers/auth.js');
    const user = await registerTestUser();
    const server = await listen(createApp());
    try {
      const providers = await fetchAuthed(server.baseUrl, '/api/ai/providers', user.token).then(
        (r) => r.json(),
      );
      assert.equal((providers as { success: boolean }).success, true);
      const body = JSON.stringify(providers);
      assert.equal(body.includes('sk-'), false);
      assert.equal(body.toLowerCase().includes('api_key'), false);

      const status = (await fetchAuthed(server.baseUrl, '/api/ai/status', user.token).then((r) =>
        r.json(),
      )) as {
        data: { provider: string; model: string };
      };
      assert.equal(status.data.provider, 'mock');

      const test = await fetchAuthed(server.baseUrl, '/api/ai/test', user.token, {
        method: 'POST',
        body: JSON.stringify({ prompt: 'topic: enamel care hello' }),
      });
      assert.equal(test.status, 200);
      const testBody = (await test.json()) as {
        data: { provider: string; response: string; usage: unknown };
      };
      assert.equal(testBody.data.provider, 'mock');
      assert.ok(testBody.data.response.length > 0);
      assert.ok(testBody.data.usage);
    } finally {
      await server.close();
    }
  });

  it('rate limits the AI test endpoint', async () => {
    cleanup = withTempDatabase().cleanup;
    const { fetchAuthed, registerTestUser } = await import('./helpers/auth.js');
    const user = await registerTestUser();
    // Temporarily tighten limit via direct bucket fills after first call.
    const server = await listen(createApp());
    try {
      for (let i = 0; i < 10; i += 1) {
        const response = await fetchAuthed(server.baseUrl, '/api/ai/test', user.token, {
          method: 'POST',
          body: JSON.stringify({ prompt: `hello ${i}` }),
        });
        assert.equal(response.status, 200);
      }
      const limited = await fetchAuthed(server.baseUrl, '/api/ai/test', user.token, {
        method: 'POST',
        body: JSON.stringify({ prompt: 'overflow' }),
      });
      assert.equal(limited.status, 429);
      const body = (await limited.json()) as { error: { code: string } };
      assert.equal(body.error.code, 'RATE_LIMITED');
    } finally {
      await server.close();
    }
  });
});
