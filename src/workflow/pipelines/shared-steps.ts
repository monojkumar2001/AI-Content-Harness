import { AppError } from '../../core/errors/AppError.js';
import { createMockStep } from '../steps/base-step.js';
import type { WorkflowStepDefinition } from '../types/workflow.types.js';

export function validateInputStep(): WorkflowStepDefinition {
  return createMockStep(
    'validate_input',
    (context) => {
      const topic =
        typeof context.inputData.topic === 'string'
          ? context.inputData.topic
          : context.job.topic;
      if (!topic || !topic.trim()) {
        throw new AppError(400, 'Topic is required', { code: 'INVALID_JOB_INPUT' });
      }
      return {
        topic: topic.trim(),
        pipelineType: context.job.pipeline_type,
        validated: true,
      };
    },
    {
      validate(input) {
        if (input.topic !== undefined && typeof input.topic !== 'string') {
          throw new AppError(400, 'topic must be a string', { code: 'INVALID_JOB_INPUT' });
        }
      },
    },
  );
}

export function prepareOutputMockStep(): WorkflowStepDefinition {
  return createMockStep('prepare_output_mock', (context) => {
    return {
      summary: `Prepared mock output for ${context.job.title}`,
      pipelineType: context.job.pipeline_type,
      previousStepCount: Object.keys(context.previousOutputs).length,
      artifacts: [],
    };
  });
}
