import { createMockStep } from '../../steps/base-step.js';
import {
  dentalScenePlanStep,
  dentalScriptStep,
} from '../../steps/ai-content-steps.js';
import { dentalSceneImagesStep } from '../../steps/image-generation-steps.js';
import { dentalSceneVideosStep } from '../../steps/video-generation-steps.js';
import { dentalFinalAssemblyStep } from '../../steps/video-assembly-steps.js';
import { dentalVoiceoverStep } from '../../steps/voiceover-steps.js';
import { dentalSubtitleStep } from '../../steps/subtitle-steps.js';
import { dentalFinalRenderStep } from '../../steps/composition-steps.js';
import type { WorkflowPipelineDefinition } from '../../types/workflow.types.js';
import { prepareOutputMockStep, validateInputStep } from '../shared-steps.js';

export const dentalAsmrPipeline: WorkflowPipelineDefinition = {
  id: 'dental_asmr',
  name: 'Dental ASMR',
  description:
    'Calm dental ASMR pipeline with AI content, assembly, optional voiceover, subtitles, and final render',
  steps: [
    validateInputStep(),
    createMockStep('prepare_dental_topic', (context) => {
      const topic =
        (context.previousOutputs.validate_input?.topic as string | undefined) ??
        context.job.topic;
      return {
        topic,
        tone: 'calm clinical ASMR',
        constraints: ['no gore', 'soft lighting', 'whisper-friendly'],
      };
    }),
    // Keep legacy step names for resume compatibility with existing jobs.
    dentalScriptStep,
    dentalScenePlanStep,
    dentalSceneImagesStep,
    dentalSceneVideosStep,
    dentalFinalAssemblyStep,
    dentalVoiceoverStep,
    dentalSubtitleStep,
    dentalFinalRenderStep,
    prepareOutputMockStep(),
  ],
};
