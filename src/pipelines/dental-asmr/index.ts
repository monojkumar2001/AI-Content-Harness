import type { Pipeline, StepContext, StepName, StepResult } from '../../core/types.js';
import { DEFAULT_STEPS, runSharedStep } from '../shared.js';

export const dentalAsmrPipeline: Pipeline = {
  id: 'dental-asmr',
  name: 'Dental ASMR',
  description: 'Calm clinical dental ASMR shorts with safety-constrained visuals',
  steps: [...DEFAULT_STEPS],
  async runStep(ctx: StepContext, step: StepName): Promise<StepResult> {
    // Dental-specific constraints live in mock LLM prompts + negative prompts.
    return runSharedStep(ctx, step);
  },
};
