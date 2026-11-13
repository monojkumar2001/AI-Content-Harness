import { AppError } from '../../core/errors/AppError.js';
import { env } from '../../config/env.js';

type Bucket = { count: number; resetAt: number };

const loginBuckets = new Map<string, Bucket>();
const registerBuckets = new Map<string, Bucket>();

function assertLimit(
  buckets: Map<string, Bucket>,
  key: string,
  windowMs: number,
  max: number,
  message: string,
): void {
  const now = Date.now();
  const current = buckets.get(key);
  if (!current || current.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  if (current.count >= max) {
    throw new AppError(429, message, {
      code: 'RATE_LIMITED',
      details: { retryAfterMs: current.resetAt - now },
    });
  }
  current.count += 1;
  buckets.set(key, current);
}

export function assertLoginRateLimit(key: string): void {
  assertLimit(
    loginBuckets,
    key,
    env.AUTH_LOGIN_RATE_LIMIT_WINDOW_MS,
    env.AUTH_LOGIN_RATE_LIMIT_MAX,
    'Login rate limit exceeded',
  );
}

export function assertRegisterRateLimit(key: string): void {
  assertLimit(
    registerBuckets,
    key,
    env.AUTH_REGISTER_RATE_LIMIT_WINDOW_MS,
    env.AUTH_REGISTER_RATE_LIMIT_MAX,
    'Registration rate limit exceeded',
  );
}

export function resetAuthRateLimitForTests(): void {
  loginBuckets.clear();
  registerBuckets.clear();
}
