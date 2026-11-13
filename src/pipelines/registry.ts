import type { Pipeline, PipelineId } from '../core/types.js';
import { customPipeline } from './custom/index.js';
import { dentalAsmrPipeline } from './dental-asmr/index.js';
import { generalPipeline } from './general/index.js';
import { japaneseVocabLegacyPipeline } from './japanese-vocab/index.js';

const pipelines: Record<PipelineId, Pipeline> = {
  general: generalPipeline,
  'dental-asmr': dentalAsmrPipeline,
  custom: customPipeline,
  'japanese-vocab': japaneseVocabLegacyPipeline,
};

export function listPipelines(): Pipeline[] {
  return Object.values(pipelines);
}

export function getPipeline(id: PipelineId): Pipeline {
  const pipeline = pipelines[id];
  if (!pipeline) {
    throw new Error(`Unknown pipeline: ${id}`);
  }
  return pipeline;
}

export function isPipelineId(value: string): value is PipelineId {
  return value in pipelines;
}
