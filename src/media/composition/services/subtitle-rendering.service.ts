import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { CompositionError } from '../errors/composition.error.js';
import type { CompositionConfig, SubtitleFormat } from '../types/composition.types.js';
import { assertBanglaFontAvailable, textContainsBangla } from '../utils/bangla-font.js';
import { escapeFfmpegFilterPath, hexToAssPrimaryColour } from '../utils/path-escape.js';
import { assertReadableMediaFile } from '../validation/source-validation.js';

function parseTimestampToSeconds(value: string, format: SubtitleFormat): number {
  const normalized = value.trim().replace(',', '.');
  const parts = normalized.split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n))) {
    throw new CompositionError('SUBTITLE_INVALID', `Invalid subtitle timestamp: ${value}`, {
      retryable: false,
    });
  }
  if (parts.length === 3) {
    return parts[0]! * 3600 + parts[1]! * 60 + parts[2]!;
  }
  if (parts.length === 2 && format === 'vtt') {
    return parts[0]! * 60 + parts[1]!;
  }
  throw new CompositionError('SUBTITLE_INVALID', `Unsupported subtitle timestamp: ${value}`, {
    retryable: false,
  });
}

export async function validateSubtitleFile(options: {
  absolutePath: string;
  format: SubtitleFormat;
  videoDurationSeconds: number;
  config: CompositionConfig;
}): Promise<{ textSample: string; cueCount: number; requiresBanglaFont: boolean }> {
  await assertReadableMediaFile(options.absolutePath, 'Subtitle file');
  const raw = await readFile(options.absolutePath, 'utf8');
  if (!raw.trim()) {
    throw new CompositionError('SUBTITLE_INVALID', 'Subtitle file is empty', {
      retryable: false,
    });
  }

  const requiresBanglaFont = textContainsBangla(raw);
  if (options.config.subtitleMode === 'burn' && requiresBanglaFont) {
    await assertBanglaFontAvailable(options.config.subtitleFontFile, raw);
  }

  const timePattern =
    options.format === 'srt'
      ? /(\d{2}:\d{2}:\d{2},\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2},\d{3})/g
      : /([\d:.]+)\s*-->\s*([\d:.]+)/g;

  let match: RegExpExecArray | null;
  let cueCount = 0;
  while ((match = timePattern.exec(raw)) !== null) {
    const start = parseTimestampToSeconds(match[1]!, options.format);
    const end = parseTimestampToSeconds(match[2]!, options.format);
    if (end < start) {
      throw new CompositionError('SUBTITLE_INVALID', 'Subtitle cue end precedes start', {
        retryable: false,
        details: { start, end },
      });
    }
    if (start > options.videoDurationSeconds + 0.5) {
      throw new CompositionError(
        'SUBTITLE_INVALID',
        `Subtitle cue starts after video duration (${start}s > ${options.videoDurationSeconds}s)`,
        { retryable: false },
      );
    }
    cueCount += 1;
  }

  if (cueCount === 0) {
    throw new CompositionError('SUBTITLE_INVALID', 'No subtitle cues found', {
      retryable: false,
    });
  }

  return { textSample: raw.slice(0, 500), cueCount, requiresBanglaFont };
}

export function buildBurnSubtitleVf(
  subtitlePath: string,
  config: CompositionConfig,
): string {
  const escaped = escapeFfmpegFilterPath(subtitlePath);
  const alignment =
    config.subtitlePosition === 'top' ? 8 : config.subtitlePosition === 'middle' ? 5 : 2;
  const primary = hexToAssPrimaryColour(config.subtitleFontColor);
  const backColour = config.subtitleBackground ? '&H80000000&' : '&H00000000&';
  const styleParts = [
    `FontSize=${config.subtitleFontSize}`,
    `PrimaryColour=${primary}`,
    `OutlineColour=&H00000000&`,
    `BackColour=${backColour}`,
    `BorderStyle=${config.subtitleBackground ? 3 : 1}`,
    `Outline=1`,
    `Shadow=0`,
    `Alignment=${alignment}`,
  ];

  if (config.subtitleFontFile) {
    const fontsDir = escapeFfmpegFilterPath(path.dirname(config.subtitleFontFile));
    return `subtitles='${escaped}':fontsdir='${fontsDir}':force_style='${styleParts.join(',')}'`;
  }
  return `subtitles='${escaped}':force_style='${styleParts.join(',')}'`;
}
