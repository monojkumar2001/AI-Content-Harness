import type { Request, Response } from 'express';
import { assertAiTestRateLimit } from './ai.rate-limit.js';
import { aiTestSchema } from './ai.schemas.js';
import { aiModuleService } from './ai.service.js';

export class AiController {
  listProviders(_req: Request, res: Response): void {
    res.json({ success: true, data: aiModuleService.listProviders() });
  }

  getStatus(_req: Request, res: Response): void {
    res.json({ success: true, data: aiModuleService.getStatus() });
  }

  async test(req: Request, res: Response): Promise<void> {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    assertAiTestRateLimit(ip);
    const body = aiTestSchema.parse(req.body);
    const result = await aiModuleService.testPrompt({
      prompt: body.prompt,
      ...(body.systemInstruction !== undefined
        ? { systemInstruction: body.systemInstruction }
        : {}),
    });
    res.json({ success: true, data: result });
  }
}

export const aiController = new AiController();
