import type { JobRow, ProjectRow } from '../../database/types.js';
import { parseJson } from '../../utils/json.js';
import {
  calculateProgress,
  type WorkflowContext,
} from '../types/workflow.types.js';

export function buildWorkflowContext(input: {
  job: JobRow;
  project: ProjectRow;
  previousOutputs: Record<string, Record<string, unknown>>;
  currentStepName: string;
  stepOrder: number;
  totalSteps: number;
  completedSteps: number;
  cancellationRequested: boolean;
}): WorkflowContext {
  return {
    job: input.job,
    project: input.project,
    inputData: parseJson<Record<string, unknown>>(input.job.input_data, {}),
    previousOutputs: input.previousOutputs,
    currentStepName: input.currentStepName,
    stepOrder: input.stepOrder,
    totalSteps: input.totalSteps,
    completedSteps: input.completedSteps,
    progress: calculateProgress(input.completedSteps, input.totalSteps),
    cancellationRequested: input.cancellationRequested,
  };
}
