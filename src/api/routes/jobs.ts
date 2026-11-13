import { Router } from 'express';
import { z } from 'zod';
import { orchestrator } from '../../core/orchestrator.js';
import { listArtifacts } from '../../database/repositories.js';
import { isPipelineId } from '../../pipelines/registry.js';

export const jobsRouter = Router();

const createJobSchema = z.object({
  topic: z.string().min(1),
  pipelineId: z.string().min(1),
});

const approveSchema = z.object({
  approvedBy: z.string().min(1).default('operator'),
  notes: z.string().optional(),
});

jobsRouter.post('/jobs', async (req, res) => {
  const parsed = createJobSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid body', details: parsed.error.issues });
    return;
  }
  if (!isPipelineId(parsed.data.pipelineId)) {
    res.status(400).json({ error: `Unknown pipelineId: ${parsed.data.pipelineId}` });
    return;
  }
  try {
    const job = await orchestrator.createAndEnqueue(parsed.data);
    res.status(201).json({ job });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    res.status(400).json({ error: message });
  }
});

jobsRouter.get('/jobs', (_req, res) => {
  res.json({ jobs: orchestrator.list() });
});

jobsRouter.get('/jobs/:id', (req, res) => {
  const detail = orchestrator.getJobDetail(req.params.id ?? '');
  if (!detail) {
    res.status(404).json({ error: 'Job not found' });
    return;
  }
  res.json(detail);
});

jobsRouter.post('/jobs/:id/resume', (req, res) => {
  try {
    const job = orchestrator.resume(req.params.id ?? '');
    res.json({ job });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    res.status(400).json({ error: message });
  }
});

jobsRouter.post('/jobs/:id/cancel', (req, res) => {
  try {
    const job = orchestrator.cancel(req.params.id ?? '');
    res.json({ job });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    res.status(400).json({ error: message });
  }
});

jobsRouter.post('/jobs/:id/approve', async (req, res) => {
  const parsed = approveSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid body', details: parsed.error.issues });
    return;
  }
  try {
    const job = await orchestrator.approve(
      req.params.id ?? '',
      parsed.data.approvedBy,
      parsed.data.notes,
    );
    res.json({ job });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    res.status(400).json({ error: message });
  }
});

jobsRouter.get('/jobs/:id/artifacts', (req, res) => {
  const detail = orchestrator.getJobDetail(req.params.id ?? '');
  if (!detail) {
    res.status(404).json({ error: 'Job not found' });
    return;
  }
  res.json({ artifacts: listArtifacts(req.params.id ?? '') });
});
