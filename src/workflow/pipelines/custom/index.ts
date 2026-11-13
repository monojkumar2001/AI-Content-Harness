import { createMockStep } from '../../steps/base-step.js';
import type { WorkflowPipelineDefinition } from '../../types/workflow.types.js';
import { prepareOutputMockStep, validateInputStep } from '../shared-steps.js';

export const customPipeline: WorkflowPipelineDefinition = {
  id: 'custom',
  name: 'Custom Pipeline',
  description: 'Mock extensible custom pipeline stub',
  steps: [
    validateInputStep(),
    createMockStep('prepare_custom_workflow', (context) => {
      return {
        topic: context.job.topic,
        mode: 'custom',
        notes: 'Custom mock workflow prepared',
      };
    }),
    prepareOutputMockStep(),
  ],
};
