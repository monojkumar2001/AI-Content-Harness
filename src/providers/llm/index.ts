import { env } from '../../config/env.js';
import { MockLlmProvider } from './mock.js';
import type { LlmProvider } from './types.js';

export type { LlmProvider, ScriptRequest } from './types.js';
export { MockLlmProvider } from './mock.js';

export function createLlmProvider(): LlmProvider {
  // Live providers can be wired here later without changing the orchestrator.
  if (env.PROVIDER_MODE === 'live') {
    // Intentionally fall back to mock until real SDKs are added.
    return new MockLlmProvider();
  }
  return new MockLlmProvider();
}
