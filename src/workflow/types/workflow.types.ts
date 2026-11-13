import type { JobRow, PipelineType, ProjectRow } from '../../database/types.js';

export interface WorkflowStepResult {
  output: Record<string, unknown>;
}

export interface WorkflowStepDefinition {
  name: string;
  maxAttempts?: number;
  validate?(input: Record<string, unknown>): void;
  execute(context: WorkflowContext): Promise<WorkflowStepResult> | WorkflowStepResult;
}

export interface WorkflowPipelineDefinition {
  id: PipelineType;
  name: string;
  description: string;
  steps: WorkflowStepDefinition[];
}

export interface WorkflowContext {
  job: JobRow;
  project: ProjectRow;
  inputData: Record<string, unknown>;
  previousOutputs: Record<string, Record<string, unknown>>;
  currentStepName: string;
  stepOrder: number;
  totalSteps: number;
  completedSteps: number;
  progress: number;
  cancellationRequested: boolean;
}

export function calculateProgress(completedSteps: number, totalSteps: number): number {
  if (totalSteps <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round((completedSteps / totalSteps) * 100)));
}
