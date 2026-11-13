import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

loadDotenv();

const envSchema = z
  .object({
    PORT: z.coerce.number().int().positive().default(3000),
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    APP_NAME: z.string().min(1).default('universal-ai-content-harness'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    OPENAI_API_KEY: z.string().optional().default(''),
    ANTHROPIC_API_KEY: z.string().optional().default(''),
    PROVIDER_MODE: z.enum(['mock', 'live']).default('mock'),
    DATABASE_PATH: z.string().min(1).default('./storage/database/content-harness.sqlite'),
    STORAGE_DIR: z.string().min(1).default('./storage/assets'),
    MAX_STEP_RETRIES: z.coerce.number().int().min(1).default(3),
    WORKER_POLL_MS: z.coerce.number().int().positive().default(1000),
    WORKER_ENABLED: z.preprocess((value) => {
      if (value === undefined || value === null || value === '') {
        return true;
      }
      if (typeof value === 'boolean') {
        return value;
      }
      return !['0', 'false', 'no', 'off'].includes(String(value).toLowerCase());
    }, z.boolean()),
    AI_PROVIDER: z.enum(['mock', 'gemini', 'openai']).default('mock'),
    AI_MODEL: z.string().min(1).default('mock-content-v1'),
    AI_API_KEY: z.string().optional().default(''),
    AI_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
    AI_MAX_RETRIES: z.coerce.number().int().min(1).default(3),
    AI_TEMPERATURE: z.coerce.number().min(0).max(2).default(0.4),
    AI_MAX_TOTAL_DURATION_SECONDS: z.coerce.number().int().positive().default(180),
    AI_TEST_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60000),
    AI_TEST_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
    IMAGE_PROVIDER: z.enum(['mock', 'gemini', 'openai']).default('mock'),
    IMAGE_MODEL: z.string().min(1).default('mock-image-v1'),
    IMAGE_API_KEY: z.string().optional().default(''),
    IMAGE_TIMEOUT_MS: z.coerce.number().int().positive().default(120000),
    IMAGE_MAX_RETRIES: z.coerce.number().int().min(1).default(2),
    IMAGE_DEFAULT_FORMAT: z.enum(['png', 'jpeg', 'webp']).default('png'),
    IMAGE_DEFAULT_QUALITY: z
      .enum(['standard', 'hd', 'low', 'medium', 'high', 'auto'])
      .default('standard'),
    IMAGE_MAX_FILE_BYTES: z.coerce
      .number()
      .int()
      .positive()
      .default(15 * 1024 * 1024),
    IMAGE_DEFAULT_ASPECT_RATIO: z.enum(['9:16', '16:9', '1:1', '4:5', '3:4']).default('9:16'),
    VIDEO_PROVIDER: z.enum(['mock', 'gemini']).default('mock'),
    VIDEO_MODEL: z.string().min(1).default('mock-video-v1'),
    VIDEO_API_KEY: z.string().optional().default(''),
    VIDEO_TIMEOUT_MS: z.coerce.number().int().positive().default(300000),
    VIDEO_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(5000),
    VIDEO_MAX_RETRIES: z.coerce.number().int().min(1).default(2),
    VIDEO_DEFAULT_DURATION_SECONDS: z.coerce.number().int().min(1).max(30).default(5),
    VIDEO_DEFAULT_ASPECT_RATIO: z.enum(['9:16', '16:9', '1:1']).default('9:16'),
    VIDEO_DEFAULT_RESOLUTION: z.string().optional().default(''),
    VIDEO_MAX_FILE_BYTES: z.coerce
      .number()
      .int()
      .positive()
      .default(100 * 1024 * 1024),
    VIDEO_UPLOAD_MAX_BYTES: z.coerce
      .number()
      .int()
      .positive()
      .default(100 * 1024 * 1024),
    FFMPEG_PATH: z.string().optional().default(''),
    FFPROBE_PATH: z.string().optional().default(''),
    FFMPEG_TIMEOUT_MS: z.coerce.number().int().positive().default(600000),
    FFMPEG_MAX_CONCURRENT_JOBS: z.coerce.number().int().min(1).default(1),
    VIDEO_ASSEMBLY_DEFAULT_FORMAT: z.enum(['mp4']).default('mp4'),
    VIDEO_ASSEMBLY_DEFAULT_CODEC: z.string().min(1).default('libx264'),
    VIDEO_ASSEMBLY_DEFAULT_PRESET: z.string().min(1).default('medium'),
    VIDEO_ASSEMBLY_DEFAULT_CRF: z.coerce.number().int().min(0).max(51).default(23),
    VIDEO_ASSEMBLY_DEFAULT_FPS: z.coerce.number().positive().default(30),
    VIDEO_ASSEMBLY_DEFAULT_ASPECT_RATIO: z.enum(['9:16', '16:9', '1:1']).default('9:16'),
    VIDEO_ASSEMBLY_FIT_POLICY: z.enum(['contain', 'cover']).default('contain'),
    VIDEO_ASSEMBLY_MAX_OUTPUT_BYTES: z.coerce
      .number()
      .int()
      .positive()
      .default(500 * 1024 * 1024),
    TTS_PROVIDER: z.enum(['mock', 'openai', 'gemini']).default('mock'),
    TTS_MODEL: z.string().min(1).default('mock-tts-v1'),
    TTS_API_KEY: z.string().optional().default(''),
    TTS_TIMEOUT_MS: z.coerce.number().int().positive().default(120000),
    TTS_MAX_RETRIES: z.coerce.number().int().min(1).default(2),
    TTS_DEFAULT_LANGUAGE: z.string().min(2).default('en-US'),
    TTS_DEFAULT_FORMAT: z.enum(['mp3', 'wav', 'opus', 'aac', 'flac', 'pcm']).default('mp3'),
    TTS_DEFAULT_SPEED: z.coerce.number().min(0.25).max(4).default(1),
    TTS_DEFAULT_VOICE: z.string().min(1).default('alloy'),
    TTS_MAX_TEXT_LENGTH: z.coerce.number().int().positive().default(4096),
    TTS_MAX_AUDIO_FILE_BYTES: z.coerce
      .number()
      .int()
      .positive()
      .default(25 * 1024 * 1024),
    SUBTITLE_MAX_CHARS_PER_CUE: z.coerce.number().int().min(20).max(200).default(84),
    SUBTITLE_WORDS_PER_MINUTE: z.coerce.number().positive().max(400).default(160),
    COMPOSITION_DEFAULT_VOICEOVER_VOLUME: z.coerce.number().min(0).max(2).default(1),
    COMPOSITION_DEFAULT_MUSIC_VOLUME: z.coerce.number().min(0).max(1).default(0.18),
    COMPOSITION_MUSIC_FADE_IN_SECONDS: z.coerce.number().min(0).max(30).default(1),
    COMPOSITION_MUSIC_FADE_OUT_SECONDS: z.coerce.number().min(0).max(30).default(2),
    COMPOSITION_AUDIO_DUCKING_ENABLED: z.preprocess((value) => {
      if (value === undefined || value === null || value === '') {
        return true;
      }
      if (typeof value === 'boolean') {
        return value;
      }
      return !['0', 'false', 'no', 'off'].includes(String(value).toLowerCase());
    }, z.boolean()),
    COMPOSITION_SUBTITLE_MODE: z.enum(['burn', 'embed', 'omit']).default('burn'),
    COMPOSITION_SUBTITLE_FONT_FILE: z.string().optional().default(''),
    COMPOSITION_SUBTITLE_FONT_SIZE: z.coerce.number().int().min(10).max(96).default(28),
    COMPOSITION_MAX_OUTPUT_BYTES: z.coerce
      .number()
      .int()
      .positive()
      .default(500 * 1024 * 1024),
    COMPOSITION_OUTPUT_QUALITY: z.enum(['draft', 'standard', 'high']).default('standard'),
    AUTH_SESSION_TTL_SECONDS: z.coerce.number().int().min(300).max(60 * 60 * 24 * 30).default(86400),
    AUTH_PASSWORD_MIN_LENGTH: z.coerce.number().int().min(8).max(128).default(10),
    AUTH_LOGIN_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60000),
    AUTH_LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
    AUTH_REGISTER_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60000),
    AUTH_REGISTER_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
    AUTH_ALLOW_LEGACY_CLAIM: z.preprocess((value) => {
      if (value === undefined || value === null || value === '') {
        return false;
      }
      if (typeof value === 'boolean') {
        return value;
      }
      return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
    }, z.boolean()),
  })
  .superRefine((value, ctx) => {
    if (value.NODE_ENV === 'production' && value.AUTH_ALLOW_LEGACY_CLAIM) {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_ALLOW_LEGACY_CLAIM'],
        message: 'AUTH_ALLOW_LEGACY_CLAIM must be false in production',
      });
    }
    if (value.AI_PROVIDER !== 'mock' && !value.AI_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['AI_API_KEY'],
        message: `AI_API_KEY is required when AI_PROVIDER=${value.AI_PROVIDER}`,
      });
    }
    if (value.AI_PROVIDER === 'openai' && value.AI_MODEL.startsWith('gemini-')) {
      ctx.addIssue({
        code: 'custom',
        path: ['AI_MODEL'],
        message: 'AI_MODEL is incompatible with openai provider',
      });
    }
    if (value.AI_PROVIDER === 'gemini' && value.AI_MODEL.startsWith('gpt-')) {
      ctx.addIssue({
        code: 'custom',
        path: ['AI_MODEL'],
        message: 'AI_MODEL is incompatible with gemini provider',
      });
    }

    if (value.IMAGE_PROVIDER !== 'mock' && !value.IMAGE_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['IMAGE_API_KEY'],
        message: `IMAGE_API_KEY is required when IMAGE_PROVIDER=${value.IMAGE_PROVIDER}`,
      });
    }
    if (
      value.IMAGE_PROVIDER === 'openai' &&
      (value.IMAGE_MODEL.startsWith('imagen-') || value.IMAGE_MODEL.startsWith('gemini-'))
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['IMAGE_MODEL'],
        message: 'IMAGE_MODEL is incompatible with openai image provider',
      });
    }
    if (
      value.IMAGE_PROVIDER === 'gemini' &&
      (value.IMAGE_MODEL.startsWith('gpt-') || value.IMAGE_MODEL.startsWith('dall-e'))
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['IMAGE_MODEL'],
        message: 'IMAGE_MODEL is incompatible with gemini image provider',
      });
    }

    if (value.VIDEO_PROVIDER !== 'mock' && !value.VIDEO_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['VIDEO_API_KEY'],
        message: `VIDEO_API_KEY is required when VIDEO_PROVIDER=${value.VIDEO_PROVIDER}`,
      });
    }
    if (
      value.VIDEO_PROVIDER === 'gemini' &&
      (value.VIDEO_MODEL.startsWith('gpt-') ||
        value.VIDEO_MODEL.startsWith('dall-e') ||
        value.VIDEO_MODEL.startsWith('sora'))
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['VIDEO_MODEL'],
        message: 'VIDEO_MODEL is incompatible with gemini video provider',
      });
    }

    if (value.TTS_PROVIDER !== 'mock' && !value.TTS_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['TTS_API_KEY'],
        message: `TTS_API_KEY is required when TTS_PROVIDER=${value.TTS_PROVIDER}`,
      });
    }
    if (
      value.TTS_PROVIDER === 'openai' &&
      (value.TTS_MODEL.startsWith('gemini-') || value.TTS_MODEL.includes('flash-preview-tts'))
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['TTS_MODEL'],
        message: 'TTS_MODEL is incompatible with openai TTS provider',
      });
    }
    if (
      value.TTS_PROVIDER === 'gemini' &&
      (value.TTS_MODEL.startsWith('tts-') || value.TTS_MODEL.startsWith('gpt-'))
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['TTS_MODEL'],
        message: 'TTS_MODEL is incompatible with gemini TTS provider',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

function parseEnv(): Env {
  // Prefer AI_API_KEY; fall back to legacy OPENAI_API_KEY only when unset.
  if (!process.env.AI_API_KEY && process.env.OPENAI_API_KEY) {
    process.env.AI_API_KEY = process.env.OPENAI_API_KEY;
  }
  // Prefer IMAGE_API_KEY; allow reuse of AI_API_KEY / OPENAI_API_KEY when unset.
  if (!process.env.IMAGE_API_KEY) {
    if (process.env.AI_API_KEY) {
      process.env.IMAGE_API_KEY = process.env.AI_API_KEY;
    } else if (process.env.OPENAI_API_KEY) {
      process.env.IMAGE_API_KEY = process.env.OPENAI_API_KEY;
    }
  }
  // Prefer VIDEO_API_KEY; allow reuse of IMAGE_API_KEY / AI_API_KEY when unset.
  if (!process.env.VIDEO_API_KEY) {
    if (process.env.IMAGE_API_KEY) {
      process.env.VIDEO_API_KEY = process.env.IMAGE_API_KEY;
    } else if (process.env.AI_API_KEY) {
      process.env.VIDEO_API_KEY = process.env.AI_API_KEY;
    }
  }
  // Prefer TTS_API_KEY; allow reuse of AI/IMAGE keys when unset.
  if (!process.env.TTS_API_KEY) {
    if (process.env.AI_API_KEY) {
      process.env.TTS_API_KEY = process.env.AI_API_KEY;
    } else if (process.env.IMAGE_API_KEY) {
      process.env.TTS_API_KEY = process.env.IMAGE_API_KEY;
    } else if (process.env.OPENAI_API_KEY) {
      process.env.TTS_API_KEY = process.env.OPENAI_API_KEY;
    }
  }

  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return result.data;
}

export const env = parseEnv();
