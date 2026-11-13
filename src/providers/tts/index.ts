export type {
  TtsGenerateRequest,
  TtsGenerateResult,
  TtsProviderInfo,
  TtsProviderName,
  TtsAudioFormat,
} from './types/tts.types.js';
export type { TtsProvider } from './interfaces/tts-provider.interface.js';
export { TtsProviderError, isRetryableTtsError } from './errors/tts-provider.error.js';
export { ttsProviderService } from './services/tts-provider.service.js';
export { MockTtsProvider, MOCK_TTS_WAV, buildMockWavFixture } from './providers/mock-tts.provider.js';
export { OpenAiTtsProvider } from './providers/openai-tts.provider.js';
export { GeminiTtsProvider } from './providers/gemini-tts.provider.js';
export {
  parseTtsGenerateRequest,
  splitTextForTts,
} from './schemas/tts-request.schema.js';
export { validateAudioBytes, detectAudioFormat } from './validation/audio-file.js';
