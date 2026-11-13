import { env } from '../../../config/env.js';
import type { AiProvider } from '../interfaces/ai-provider.interface.js';
import type {
  AiProviderInfo,
  AiTextRequest,
  AiTextResult,
} from '../types/ai.types.js';
import { BaseAiProvider } from './base.provider.js';
import { AiProviderError } from '../errors/ai-provider.error.js';

export class MockAiProvider extends BaseAiProvider implements AiProvider {
  readonly id = 'mock' as const;
  readonly model: string;

  constructor(model = env.AI_MODEL || 'mock-content-v1') {
    super();
    this.model = model;
  }

  getInfo(): AiProviderInfo {
    return {
      id: this.id,
      label: 'Mock AI Provider',
      configured: true,
      requiresApiKey: false,
      defaultModel: this.model,
    };
  }

  async generateText(request: AiTextRequest): Promise<AiTextResult> {
    const started = Date.now();
    if (request.prompt.includes('__FORCE_TIMEOUT__')) {
      throw new AiProviderError('TIMEOUT', 'Forced mock timeout', {
        retryable: true,
        provider: this.id,
      });
    }
    if (request.prompt.includes('__FORCE_RATE_LIMIT__')) {
      throw new AiProviderError('RATE_LIMIT', 'Forced mock rate limit', {
        retryable: true,
        provider: this.id,
      });
    }
    if (request.prompt.includes('__FORCE_AUTH__')) {
      throw new AiProviderError('AUTH', 'Forced mock auth failure', {
        retryable: false,
        provider: this.id,
      });
    }

    const topicMatch = /topic[:\s]+([^\n.]+)/i.exec(request.prompt);
    const topic = topicMatch?.[1]?.trim() || 'content topic';
    const isRepairPass = request.prompt.includes('previous response was invalid');
    const wantsScenePlan =
      request.prompt.includes('schema named "scene_plan"') ||
      (request.prompt.includes('"visual_description"') &&
        request.prompt.includes('"scene_number"') &&
        request.prompt.includes('"scenes"'));
    const wantsScript =
      request.prompt.includes('schema named "script"') ||
      (request.prompt.includes('"hashtags"') &&
        request.prompt.includes('"estimated_duration_seconds"'));
    const wantsClipRank =
      request.prompt.includes('schema named "clip_rank"') ||
      request.prompt.includes('"rankedIds"');

    let text: string;
    if (isRepairPass && wantsScript) {
      text = JSON.stringify({
        title: 'Repaired Title',
        hook: 'Repaired hook',
        script: 'Repaired script body',
        description: 'Repaired description',
        hashtags: ['#repaired'],
        estimated_duration_seconds: 20,
      });
    } else if (request.prompt.includes('__INVALID_JSON__') && !isRepairPass) {
      text = 'this is not json';
    } else if (wantsScenePlan) {
      text = JSON.stringify({
        scenes: [
          {
            scene_number: 1,
            duration_seconds: 5,
            narration: `Open with a hook about ${topic}.`,
            visual_description: `Clean vertical shot introducing ${topic}.`,
            on_screen_text: topic,
            transition: 'cut',
          },
          {
            scene_number: 2,
            duration_seconds: 12,
            narration: `Explain one practical point about ${topic}.`,
            visual_description: `Simple demonstration visuals for ${topic}.`,
            on_screen_text: 'Key tip',
            transition: 'fade',
          },
          {
            scene_number: 3,
            duration_seconds: 8,
            narration: 'Close with a calm actionable reminder.',
            visual_description: 'Soft closing frame with CTA card.',
            on_screen_text: 'Follow for more',
            transition: 'fade',
          },
        ],
      });
    } else if (wantsClipRank) {
      const ids = [...request.prompt.matchAll(/id=([0-9a-f-]{8,})/gi)].map((match) => match[1]!);
      const unique = [...new Set(ids)].slice(0, 5);
      text = JSON.stringify({ rankedIds: unique.length > 0 ? unique : ['mock-segment'] });
    } else if (wantsScript) {
      text = JSON.stringify({
        title: `${topic} — Short`,
        hook: `Watch this before you forget: ${topic}`,
        script: `Hook about ${topic}. Share one clear insight. End with a simple takeaway.`,
        description: `A short-form video about ${topic}.`,
        hashtags: ['#shorts', '#tips', '#learning'],
        estimated_duration_seconds: 30,
      });
    } else {
      text = `Mock response for: ${topic}`;
    }

    // Simulate tiny latency without depending on real timers in tests.
    const durationMs = Math.max(1, Date.now() - started);
    return {
      provider: this.id,
      model: this.model,
      text,
      usage: {
        inputTokens: Math.ceil(request.prompt.length / 4),
        outputTokens: Math.ceil(text.length / 4),
        totalTokens: Math.ceil((request.prompt.length + text.length) / 4),
      },
      durationMs,
      finishedAt: new Date().toISOString(),
    };
  }
}
