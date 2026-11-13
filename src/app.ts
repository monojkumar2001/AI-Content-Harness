import cors from 'cors';
import express from 'express';
import { errorHandler } from './middleware/errorHandler.js';
import { notFound } from './middleware/notFound.js';
import { requestLogger } from './middleware/requestLogger.js';
import { aiRoutes } from './modules/ai/ai.routes.js';
import { assetRoutes } from './modules/assets/asset.routes.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { jobRoutes } from './modules/jobs/job.routes.js';
import { mediaRoutes } from './modules/media/media.routes.js';
import { musicRoutes } from './modules/music/music.routes.js';
import { projectRoutes } from './modules/projects/project.routes.js';
import { reviewRoutes } from './modules/reviews/review.routes.js';
import { ttsRoutes } from './modules/tts/tts.routes.js';
import { characterRoutes } from './modules/characters/character.routes.js';
import { videoRoutes } from './modules/videos/video.routes.js';
import { workflowLogRoutes } from './modules/workflow-logs/workflow-log.routes.js';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.use(cors());
  app.use(express.json({ limit: '2mb' }));
  app.use(requestLogger);

  app.use('/api', healthRoutes);
  app.use('/api', authRoutes);
  app.use('/api', projectRoutes);
  app.use('/api', jobRoutes);
  app.use('/api', assetRoutes);
  app.use('/api', videoRoutes);
  app.use('/api', characterRoutes);
  app.use('/api', workflowLogRoutes);
  app.use('/api', aiRoutes);
  app.use('/api', mediaRoutes);
  app.use('/api', ttsRoutes);
  app.use('/api', musicRoutes);
  app.use('/api', reviewRoutes);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
