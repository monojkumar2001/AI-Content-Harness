import type { Pipeline, StepContext, StepName, StepResult } from '../../core/types.js';
import { DEFAULT_STEPS, runSharedStep } from '../shared.js';

/**
 * Custom pipeline stub — same step chain today, intended for config-driven
 * step enablement in a later iteration without rewriting the engine.
 */
export const customPipeline: Pipeline = {
  id: 'custom',
  name: 'Custom Pipeline',
  description: 'Extensible custom content pipeline stub',
  steps: [...DEFAULT_STEPS],
  async runStep(ctx: StepContext, step: StepName): Promise<StepResult> {
    return runSharedStep(ctx, step);
  },
};
