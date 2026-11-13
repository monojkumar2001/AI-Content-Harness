import { z } from 'zod';
import { env } from '../../../config/env.js';
import type { CompositionConfig } from '../types/composition.types.js';

const hexColor = z
  .string()
  .regex(/^#?[0-9A-Fa-f]{6}$/, 'subtitleFontColor must be a 6-digit hex color');

const resolutionSchema = z.object({
  width: z.number().int().min(16).max(7680),
  height: z.number().int().min(16).max(4320),
});

function defaultResolution(aspect: '9:16' | '16:9' | '1:1'): { width: number; height: number } {
  if (aspect === '16:9') return { width: 1920, height: 1080 };
  if (aspect === '1:1') return { width: 1080, height: 1080 };
  return { width: 1080, height: 1920 };
}

function qualityToCrfPreset(quality: 'draft' | 'standard' | 'high'): {
  crf: number;
  preset: string;
} {
  if (quality === 'draft') return { crf: 28, preset: 'veryfast' };
  if (quality === 'high') return { crf: 18, preset: 'slow' };
  return { crf: env.VIDEO_ASSEMBLY_DEFAULT_CRF, preset: env.VIDEO_ASSEMBLY_DEFAULT_PRESET };
}

export const compositionConfigInputSchema = z
  .object({
    voiceoverEnabled: z.boolean().optional(),
    backgroundMusicEnabled: z.boolean().optional(),
    subtitlesEnabled: z.boolean().optional(),
    subtitleFormat: z.enum(['srt', 'vtt']).optional(),
    subtitleMode: z.enum(['burn', 'embed', 'omit']).optional(),
    targetAspectRatio: z.enum(['9:16', '16:9', '1:1']).optional(),
    targetResolution: resolutionSchema.optional(),
    targetFps: z.number().positive().max(120).optional(),
    videoCodec: z.enum(['libx264', 'h264']).optional(),
    audioCodec: z.enum(['aac']).optional(),
    outputFormat: z.enum(['mp4']).optional(),
    audioSampleRate: z.union([z.literal(44100), z.literal(48000)]).optional(),
    voiceoverVolume: z.number().min(0).max(2).optional(),
    backgroundMusicVolume: z.number().min(0).max(1).optional(),
    musicFadeInSeconds: z.number().min(0).max(30).optional(),
    musicFadeOutSeconds: z.number().min(0).max(30).optional(),
    audioFadeOutSeconds: z.number().min(0).max(30).optional(),
    musicLoop: z.boolean().optional(),
    audioDuckingEnabled: z.boolean().optional(),
    duckingThreshold: z.number().min(0.001).max(1).optional(),
    duckingRatio: z.number().min(1).max(20).optional(),
    duckingAttackMs: z.number().min(1).max(2000).optional(),
    duckingReleaseMs: z.number().min(1).max(5000).optional(),
    subtitleFontSize: z.number().int().min(10).max(96).optional(),
    subtitlePosition: z.enum(['bottom', 'top', 'middle']).optional(),
    subtitleFontColor: hexColor.optional(),
    subtitleBackground: z.boolean().optional(),
    subtitleFontFile: z.string().max(500).nullable().optional(),
    outputQuality: z.enum(['draft', 'standard', 'high']).optional(),
    voiceoverSyncStrategy: z.enum(['chronological_pad', 'chronological_strict']).optional(),
  })
  .strict();

export type CompositionConfigInput = z.infer<typeof compositionConfigInputSchema>;

/** Reject arbitrary filter expressions — only allow safe, structured config. */
const FORBIDDEN_FILTER_CHARS = /[;|`$\\]|filter_complex|lavfi/i;

export function parseCompositionConfig(
  input: unknown,
  defaults?: Partial<CompositionConfig>,
): CompositionConfig {
  const parsed = compositionConfigInputSchema.parse(input ?? {});

  if (parsed.subtitleFontFile && FORBIDDEN_FILTER_CHARS.test(parsed.subtitleFontFile)) {
    throw new z.ZodError([
      {
        code: 'custom',
        path: ['subtitleFontFile'],
        message: 'subtitleFontFile contains disallowed characters',
      },
    ]);
  }

  const aspect =
    parsed.targetAspectRatio ??
    defaults?.targetAspectRatio ??
    (env.VIDEO_ASSEMBLY_DEFAULT_ASPECT_RATIO as '9:16' | '16:9' | '1:1');
  const quality = parsed.outputQuality ?? defaults?.outputQuality ?? 'standard';
  const { crf, preset } = qualityToCrfPreset(quality);
  const resolution = parsed.targetResolution ?? defaults?.targetResolution ?? defaultResolution(aspect);

  if (parsed.subtitleMode === 'embed' && (parsed.outputFormat ?? 'mp4') !== 'mp4') {
    throw new z.ZodError([
      {
        code: 'custom',
        path: ['subtitleMode'],
        message: 'subtitleMode=embed requires mp4 output',
      },
    ]);
  }

  return {
    voiceoverEnabled: parsed.voiceoverEnabled ?? defaults?.voiceoverEnabled ?? true,
    backgroundMusicEnabled:
      parsed.backgroundMusicEnabled ?? defaults?.backgroundMusicEnabled ?? false,
    subtitlesEnabled: parsed.subtitlesEnabled ?? defaults?.subtitlesEnabled ?? false,
    subtitleFormat: parsed.subtitleFormat ?? defaults?.subtitleFormat ?? 'srt',
    subtitleMode: parsed.subtitleMode ?? defaults?.subtitleMode ?? 'burn',
    targetResolution: resolution,
    targetAspectRatio: aspect,
    targetFps: parsed.targetFps ?? defaults?.targetFps ?? env.VIDEO_ASSEMBLY_DEFAULT_FPS,
    videoCodec: parsed.videoCodec === 'h264' ? 'libx264' : (parsed.videoCodec ?? 'libx264'),
    audioCodec: parsed.audioCodec ?? 'aac',
    outputFormat: 'mp4',
    audioSampleRate: parsed.audioSampleRate ?? defaults?.audioSampleRate ?? 48000,
    voiceoverVolume: parsed.voiceoverVolume ?? defaults?.voiceoverVolume ?? 1,
    backgroundMusicVolume:
      parsed.backgroundMusicVolume ?? defaults?.backgroundMusicVolume ?? 0.18,
    musicFadeInSeconds: parsed.musicFadeInSeconds ?? defaults?.musicFadeInSeconds ?? 1,
    musicFadeOutSeconds: parsed.musicFadeOutSeconds ?? defaults?.musicFadeOutSeconds ?? 2,
    audioFadeOutSeconds: parsed.audioFadeOutSeconds ?? defaults?.audioFadeOutSeconds ?? 0.5,
    musicLoop: parsed.musicLoop ?? defaults?.musicLoop ?? true,
    audioDuckingEnabled: parsed.audioDuckingEnabled ?? defaults?.audioDuckingEnabled ?? true,
    duckingThreshold: parsed.duckingThreshold ?? defaults?.duckingThreshold ?? 0.02,
    duckingRatio: parsed.duckingRatio ?? defaults?.duckingRatio ?? 6,
    duckingAttackMs: parsed.duckingAttackMs ?? defaults?.duckingAttackMs ?? 80,
    duckingReleaseMs: parsed.duckingReleaseMs ?? defaults?.duckingReleaseMs ?? 400,
    subtitleFontSize: parsed.subtitleFontSize ?? defaults?.subtitleFontSize ?? 28,
    subtitlePosition: parsed.subtitlePosition ?? defaults?.subtitlePosition ?? 'bottom',
    subtitleFontColor: normalizeHex(parsed.subtitleFontColor ?? defaults?.subtitleFontColor ?? '#FFFFFF'),
    subtitleBackground: parsed.subtitleBackground ?? defaults?.subtitleBackground ?? true,
    subtitleFontFile:
      parsed.subtitleFontFile !== undefined
        ? parsed.subtitleFontFile
        : (defaults?.subtitleFontFile ?? (env.COMPOSITION_SUBTITLE_FONT_FILE || null)),
    outputQuality: quality,
    voiceoverSyncStrategy:
      parsed.voiceoverSyncStrategy ?? defaults?.voiceoverSyncStrategy ?? 'chronological_strict',
    pixelFormat: 'yuv420p',
    crf,
    preset,
  };
}

function normalizeHex(color: string): string {
  return color.startsWith('#') ? color : `#${color}`;
}

export function defaultCompositionConfig(
  overrides?: Partial<CompositionConfigInput>,
): CompositionConfig {
  return parseCompositionConfig(overrides ?? {});
}
