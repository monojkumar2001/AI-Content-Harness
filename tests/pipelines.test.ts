import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getPipeline, listPipelines } from '../src/pipelines/registry.js';

describe('pipelines registry', () => {
  it('lists general, dental-asmr, custom, and japanese-vocab', () => {
    const ids = listPipelines().map((p) => p.id).sort();
    assert.deepEqual(ids, ['custom', 'dental-asmr', 'general', 'japanese-vocab']);
  });

  it('shares the same high-level step chain', () => {
    const general = getPipeline('general').steps;
    const dental = getPipeline('dental-asmr').steps;
    assert.deepEqual(general, dental);
    assert.ok(general.includes('render'));
    assert.ok(general.includes('awaiting_approval'));
    assert.ok(general.includes('export'));
  });
});
