import { Router } from 'express';
import { listPipelines } from '../../pipelines/registry.js';

export const pipelinesRouter = Router();

pipelinesRouter.get('/pipelines', (_req, res) => {
  const pipelines = listPipelines().map((pipeline) => ({
    id: pipeline.id,
    name: pipeline.name,
    description: pipeline.description,
    steps: pipeline.steps,
  }));
  res.json({ pipelines });
});
