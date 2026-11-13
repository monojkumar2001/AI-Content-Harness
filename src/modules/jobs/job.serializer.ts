import type { JobRow } from '../../database/types.js';
import { parseJson } from '../../utils/json.js';

export function serializeJob(row: JobRow) {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    topic: row.topic,
    pipelineType: row.pipeline_type,
    status: row.status,
    inputData: parseJson<Record<string, unknown>>(row.input_data, {}),
    outputData: row.output_data
      ? parseJson<Record<string, unknown>>(row.output_data, {})
      : null,
    errorMessage: row.error_message,
    progress: row.progress,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    startedAt: row.started_at,
    completedAt: row.completed_at,
  };
}
