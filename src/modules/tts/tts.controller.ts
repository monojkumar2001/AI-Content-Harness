import type { Request, Response } from 'express';
import { ttsProviderService } from '../../providers/tts/services/tts-provider.service.js';

export class TtsController {
  listProviders(_req: Request, res: Response): void {
    res.json({ success: true, data: ttsProviderService.listProviders() });
  }

  getStatus(_req: Request, res: Response): void {
    res.json({ success: true, data: ttsProviderService.getStatus() });
  }
}

export const ttsController = new TtsController();
