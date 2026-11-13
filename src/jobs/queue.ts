import { orchestrator } from '../core/orchestrator.js';

/** Thin enqueue facade used by the API layer. */
export async function enqueueJob(input: { topic: string; pipelineId: string }) {
  return orchestrator.createAndEnqueue(input);
}
