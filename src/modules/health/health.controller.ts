import type { Request, Response } from 'express';
import { healthService } from './health.service.js';

export class HealthController {
  async getHealth(_req: Request, res: Response): Promise<void> {
    const status = await healthService.getStatus();
    res.status(200).json(status);
  }
}

export const healthController = new HealthController();
