import { AppError } from '../../core/errors/AppError.js';
import type { WorkflowContext, WorkflowStepDefinition, WorkflowStepResult } from '../types/workflow.types.js';

export abstract class BaseStep implements WorkflowStepDefinition {
  abstract readonly name: string;
  readonly maxAttempts?: number;

  validate(input: Record<string, unknown>): void {
    if (!input || typeof input !== 'object') {
      throw new AppError(400, `Invalid input for step ${this.name}`, {
        code: 'STEP_VALIDATION_ERROR',
      });
    }
  }

  abstract execute(context: WorkflowContext): Promise<WorkflowStepResult> | WorkflowStepResult;
}

export function createMockStep(
  name: string,
  executeFn: (context: WorkflowContext) => Record<string, unknown>,
  options?: { maxAttempts?: number; validate?: (input: Record<string, unknown>) => void },
): WorkflowStepDefinition {
  const step: WorkflowStepDefinition = {
    name,
    execute(context) {
      const output = executeFn(context);
      return { output };
    },
  };

  if (options?.maxAttempts !== undefined) {
    step.maxAttempts = options.maxAttempts;
  }
  if (options?.validate) {
    step.validate = options.validate;
  }

  return step;
}
