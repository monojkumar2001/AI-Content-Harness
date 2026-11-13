import { createMockStep } from '../../steps/base-step.js';
import {
  generalScenePlanStep,
  generalScriptStep,
} from '../../steps/ai-content-steps.js';
import { generalSceneImagesStep } from '../../steps/image-generation-steps.js';
import { generalSceneVideosStep } from '../../steps/video-generation-steps.js';
import { generalFinalAssemblyStep } from '../../steps/video-assembly-steps.js';
import { generalVoiceoverStep } from '../../steps/voiceover-steps.js';
import { generalSubtitleStep } from '../../steps/subtitle-steps.js';
import { generalFinalRenderStep } from '../../steps/composition-steps.js';
import type { WorkflowPipelineDefinition } from '../../types/workflow.types.js';
import { prepareOutputMockStep, validateInputStep } from '../shared-steps.js';

export const customPipeline: WorkflowPipelineDefinition = {
  id: 'custom',
  name: 'Custom Pipeline',
  description:
    'Custom English shorts using an uploaded character image so the character stays the same',
  steps: [
    validateInputStep(),
    createMockStep('prepare_custom_workflow', (context) => {
      return {
        topic: context.job.topic,
        mode: 'custom',
        notes: 'Custom workflow prepared',
      };
    }),
    generalScriptStep,
    generalScenePlanStep,
    generalSceneImagesStep,
    generalSceneVideosStep,
    generalFinalAssemblyStep,
    generalVoiceoverStep,
    generalSubtitleStep,
    generalFinalRenderStep,
    prepareOutputMockStep(),
  ],
};
