import { AiProviderError } from '../errors/ai-provider.error.js';
import type { AiProvider } from '../interfaces/ai-provider.interface.js';
import type {
  AiProviderInfo,
  AiProviderName,
  AiStructuredRequest,
  AiStructuredResult,
  AiTextRequest,
  AiTextResult,
} from '../types/ai.types.js';

function extractJsonObject(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1)) as unknown;
    }
    throw new AiProviderError('INVALID_RESPONSE', 'Provider did not return valid JSON', {
      retryable: true,
    });
  }
}

export abstract class BaseAiProvider implements AiProvider {
  abstract readonly id: AiProviderName;
  abstract readonly model: string;

  abstract getInfo(): AiProviderInfo;
  abstract generateText(request: AiTextRequest): Promise<AiTextResult>;

  async generateStructuredOutput<T>(
    request: AiStructuredRequest<T>,
  ): Promise<AiStructuredResult<T>> {
    const started = Date.now();
    let attempts = 0;
    let lastError: unknown;
    let usage = {
      inputTokens: null as number | null,
      outputTokens: null as number | null,
      totalTokens: null as number | null,
    };
    let rawText = '';
    let provider = this.id;
    let model = this.model;

    const maxAttempts = 2; // initial + one repair
    while (attempts < maxAttempts) {
      attempts += 1;
      const repairSuffix =
        attempts === 1
          ? ''
          : `\n\nYour previous response was invalid.\nError: ${
              lastError instanceof Error ? lastError.message : String(lastError)
            }\nReturn ONLY valid JSON matching the schema. ${request.repairHint ?? ''}`.trim();

      const prompt = `${request.prompt}

Return ONLY valid JSON (no markdown) matching this schema named "${request.schemaName}":
${request.schemaDescription}
${repairSuffix}`;

      try {
        const textResult = await this.generateText({
          ...request,
          prompt,
        });
        provider = textResult.provider;
        model = textResult.model;
        rawText = textResult.text;
        usage = textResult.usage;

        const parsed = extractJsonObject(rawText);
        const data = request.parse(parsed);
        return {
          provider,
          model,
          data,
          rawText,
          usage,
          durationMs: Date.now() - started,
          finishedAt: new Date().toISOString(),
          validationStatus: attempts === 1 ? 'valid' : 'repaired',
          attempts,
        };
      } catch (error) {
        lastError = error;
        if (error instanceof AiProviderError && !error.retryable && error.code === 'AUTH') {
          throw error;
        }
        if (attempts >= maxAttempts) {
          break;
        }
      }
    }

    throw new AiProviderError(
      'INVALID_STRUCTURED_OUTPUT',
      lastError instanceof Error ? lastError.message : 'Structured output validation failed',
      {
        retryable: false,
        provider: this.id,
        details: { attempts, rawTextPreview: rawText.slice(0, 300) },
        cause: lastError,
      },
    );
  }
}

export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  provider: string,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(
            new AiProviderError('TIMEOUT', `AI provider timed out after ${timeoutMs}ms`, {
              retryable: true,
              provider,
            }),
          );
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}
