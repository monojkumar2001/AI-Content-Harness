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

export const generalPipeline: WorkflowPipelineDefinition = {
  id: 'general',
  name: 'General Reels / Shorts',
  description:
    'General short-form content pipeline with AI content, assembly, voiceover, subtitles, and final render',
  steps: [
    validateInputStep(),
    createMockStep('prepare_topic', (context) => {
      const topic =
        (context.previousOutputs.validate_input?.topic as string | undefined) ??
        context.job.topic;
      return {
        topic,
        hook: `Why ${topic} matters right now`,
        angle: 'educational',
      };
    }),
    // Keep legacy step names for resume compatibility with existing jobs.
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
