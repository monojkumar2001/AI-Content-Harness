import type { Pipeline, StepContext, StepName, StepResult } from '../../core/types.js';
import { DEFAULT_STEPS, runSharedStep } from '../shared.js';

export const generalPipeline: Pipeline = {
  id: 'general',
  name: 'General Reels / Shorts',
  description: 'Educational and entertainment short-form video pipeline',
  steps: [...DEFAULT_STEPS],
  async runStep(ctx: StepContext, step: StepName): Promise<StepResult> {
    // General-specific nuance: slightly punchier CTA already handled in mock LLM style.
    return runSharedStep(ctx, step);
  },
};
