import { AppError } from '../../core/errors/AppError.js';
import { AiProviderError } from '../../providers/ai/errors/ai-provider.error.js';
import { aiProviderService } from '../../providers/ai/services/ai-provider.service.js';

function mapAiError(error: unknown): never {
  if (error instanceof AiProviderError) {
    const status =
      error.code === 'AUTH' || error.code === 'CONFIG'
        ? 400
        : error.code === 'RATE_LIMIT'
          ? 429
          : error.code === 'TIMEOUT'
            ? 504
            : 502;
    throw new AppError(status, error.message, {
      code: `AI_${error.code}`,
      details: { provider: error.provider ?? null },
    });
  }
  throw error;
}

export class AiModuleService {
  listProviders() {
    return aiProviderService.listProviders().map((provider) => ({
      id: provider.id,
      label: provider.label,
      configured: provider.configured,
      requiresApiKey: provider.requiresApiKey,
      defaultModel: provider.defaultModel,
    }));
  }

  getStatus() {
    try {
      const status = aiProviderService.getStatus();
      return {
        ...status,
        // Never expose secrets.
        hasApiKey: Boolean(status.requiresApiKey && status.configured),
      };
    } catch (error) {
      mapAiError(error);
    }
  }

  async testPrompt(input: { prompt: string; systemInstruction?: string }) {
    try {
      const result = await aiProviderService.generateText({
        prompt: input.prompt,
        ...(input.systemInstruction !== undefined
          ? { systemInstruction: input.systemInstruction }
          : {}),
        requestId: `ai-test:${Date.now()}:${input.prompt.slice(0, 24)}`,
      });

      return {
        success: true,
        provider: result.provider,
        model: result.model,
        response: result.text,
        usage: result.usage,
        durationMs: result.durationMs,
        finishedAt: result.finishedAt,
      };
    } catch (error) {
      mapAiError(error);
    }
  }
}

export const aiModuleService = new AiModuleService();
