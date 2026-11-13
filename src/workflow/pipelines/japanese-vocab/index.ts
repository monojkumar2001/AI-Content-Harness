import { createCompositionStep } from '../../steps/composition-steps.js';
import { createAssemblyStep } from '../../steps/video-assembly-steps.js';
import type { WorkflowPipelineDefinition } from '../../types/workflow.types.js';
import {
  buildSubtitleIndexStep,
  guardrailCheckStep,
  ingestUploadedClipsStep,
  japaneseVocabReviewStep,
  japaneseVocabValidateInputStep,
  rankCandidatesStep,
  renderBundaiTemplateStep,
} from './steps.js';

export const japaneseVocabPipeline: WorkflowPipelineDefinition = {
  id: 'japanese-vocab',
  name: 'Japanese vocab (Bundai)',
  description:
    'User-uploaded clip reels: index owned subtitles, rank clips for one word, render a Bundai 9:16 template',
  steps: [
    japaneseVocabValidateInputStep,
    ingestUploadedClipsStep,
    buildSubtitleIndexStep,
    rankCandidatesStep,
    guardrailCheckStep,
    renderBundaiTemplateStep,
    createAssemblyStep('assemble'),
    createCompositionStep('compose'),
    japaneseVocabReviewStep,
  ],
};
