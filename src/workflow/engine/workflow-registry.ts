import { AppError } from '../../core/errors/AppError.js';
import type { PipelineType } from '../../database/types.js';
import { customPipeline } from '../pipelines/custom/index.js';
import { dentalAsmrPipeline } from '../pipelines/dental-asmr/index.js';
import { generalPipeline } from '../pipelines/general/index.js';
import { japaneseVocabPipeline } from '../pipelines/japanese-vocab/index.js';
import type { WorkflowPipelineDefinition } from '../types/workflow.types.js';

const pipelines: Record<PipelineType, WorkflowPipelineDefinition> = {
  general: generalPipeline,
  dental_asmr: dentalAsmrPipeline,
  custom: customPipeline,
  'japanese-vocab': japaneseVocabPipeline,
};

export function listWorkflowPipelines(): WorkflowPipelineDefinition[] {
  return Object.values(pipelines);
}

export function getWorkflowPipeline(id: string): WorkflowPipelineDefinition {
  const pipeline = pipelines[id as PipelineType];
  if (!pipeline) {
    throw new AppError(400, `Unknown pipeline: ${id}`, {
      code: 'INVALID_PIPELINE',
      details: { pipelineType: id, available: Object.keys(pipelines) },
    });
  }
  return pipeline;
}

export function isWorkflowPipelineId(value: string): value is PipelineType {
  return value in pipelines;
}
