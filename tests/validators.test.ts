import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { validateImagePrompts, validateQualityReport, validateScript } from '../src/validators/index.js';

describe('validators', () => {
  it('accepts a valid script document', () => {
    const script = validateScript({
      title: 'Test',
      hook: 'Hook line',
      scenes: [
        {
          id: 's1',
          narration: 'Hello',
          visual: 'Wide shot',
          durationSec: 3,
        },
      ],
      cta: 'Follow',
      style: 'energetic',
    });
    assert.equal(script.scenes.length, 1);
  });

  it('rejects empty scenes', () => {
    assert.throws(() =>
      validateScript({
        title: 'Test',
        hook: 'Hook',
        scenes: [],
        cta: 'Follow',
        style: 'x',
      }),
    );
  });

  it('validates image prompts and quality reports', () => {
    const prompts = validateImagePrompts([
      { sceneId: 's1', prompt: 'A calm clinic', negativePrompt: 'gore' },
    ]);
    assert.equal(prompts[0]?.sceneId, 's1');

    const report = validateQualityReport({
      passed: true,
      checks: [{ name: 'duration_bounds', passed: true, detail: 'ok' }],
      durationSec: 12,
      resolution: { width: 1080, height: 1920 },
    });
    assert.equal(report.passed, true);
  });
});
