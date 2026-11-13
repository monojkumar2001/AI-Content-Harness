import type { Pipeline, StepContext, StepName, StepResult } from '../../core/types.js';
import { DEFAULT_STEPS, runSharedStep } from '../shared.js';

/**
 * Legacy high-level registry entry. Runtime orchestration lives in
 * `src/workflow/pipelines/japanese-vocab`.
 */
export const japaneseVocabLegacyPipeline: Pipeline = {
  id: 'japanese-vocab',
  name: 'Japanese vocab (Bundai)',
  description: 'User-owned clip reels with Bundai-style 9:16 cards',
  steps: [...DEFAULT_STEPS],
  async runStep(ctx: StepContext, step: StepName): Promise<StepResult> {
    return runSharedStep(ctx, step);
  },
};
