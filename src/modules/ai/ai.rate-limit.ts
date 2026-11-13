import { AppError } from '../../core/errors/AppError.js';
import { env } from '../../config/env.js';

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

export function assertAiTestRateLimit(key: string): void {
  const now = Date.now();
  const windowMs = env.AI_TEST_RATE_LIMIT_WINDOW_MS;
  const max = env.AI_TEST_RATE_LIMIT_MAX;
  const current = buckets.get(key);

  if (!current || current.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }

  if (current.count >= max) {
    throw new AppError(429, 'AI test endpoint rate limit exceeded', {
      code: 'RATE_LIMITED',
      details: { retryAfterMs: current.resetAt - now },
    });
  }

  current.count += 1;
  buckets.set(key, current);
}

export function resetAiTestRateLimitForTests(): void {
  buckets.clear();
}
