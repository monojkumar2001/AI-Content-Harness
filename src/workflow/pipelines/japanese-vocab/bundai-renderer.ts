import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { env } from '../../../config/env.js';
import { FfmpegError, detectFfmpegAvailability, getFfmpegRunner } from '../../../media/ffmpeg/index.js';
import type { VocabCard } from './vocab.js';

const WIDTH = 1080;
const HEIGHT = 1920;
const FPS = 30;
const TOP = 420;
const MID = 1080;
const BOT = 420;

function escapeDrawtext(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/:/g, '\\:')
    .replace(/%/g, '\\%');
}

function resolveFontFile(): string | null {
  const configured = env.COMPOSITION_SUBTITLE_FONT_FILE;
  const candidates = [
    configured,
    'C:/Windows/Fonts/meiryo.ttc',
    'C:/Windows/Fonts/YuGothM.ttc',
    'C:/Windows/Fonts/msgothic.ttc',
    'C:/Windows/Fonts/arial.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  ].filter((value): value is string => Boolean(value));
  const found = candidates.find((candidate) => existsSync(candidate));
  return found ? found.replace(/\\/g, '/') : null;
}

export async function renderBundaiClip(options: {
  sourcePath: string;
  outputPath: string;
  startSeconds: number;
  durationSeconds: number;
  card: VocabCard;
  englishSubtitle: string;
  japaneseSentence: string;
  signal?: AbortSignal;
}): Promise<void> {
  const availability = await detectFfmpegAvailability();
  if (!availability.ready) {
    throw new FfmpegError('NOT_AVAILABLE', 'FFmpeg is required for Bundai template rendering', {
      retryable: false,
    });
  }

  await mkdir(path.dirname(options.outputPath), { recursive: true });
  const font = resolveFontFile();
  const fontArg = font ? `:fontfile='${escapeDrawtext(font)}'` : '';
  const duration = Math.max(1.2, Math.min(options.durationSeconds, BUNDAI_TEMPLATE.targetDurationSeconds));
  const word = options.card.kanji || options.card.targetWord;
  const highlight = options.card.targetWord;
  const english = options.englishSubtitle || options.card.meaning || highlight;
  const japanese = options.japaneseSentence || options.card.hiragana || word;
  const romaji = options.card.romaji || '';

  const filter = [
    `[0:v]scale=${WIDTH}:${MID}:force_original_aspect_ratio=increase,crop=${WIDTH}:${MID},setsar=1,fps=${FPS}[mid]`,
    `color=0xB8F5C8:s=${WIDTH}x${TOP}:d=${duration},fps=${FPS}[topbg]`,
    `color=black:s=${WIDTH}x${BOT}:d=${duration},fps=${FPS}[botbg]`,
    `[topbg]drawtext=text='${escapeDrawtext(romaji || highlight)}'${fontArg}:fontsize=42:fontcolor=0x12352E:x=(w-text_w)/2:y=70,` +
      `drawtext=text='${escapeDrawtext(options.card.meaning || '')}'${fontArg}:fontsize=32:fontcolor=0x12352E:x=(w-text_w)/2:y=130,` +
      `drawtext=text='${escapeDrawtext(options.card.hiragana || '')}'${fontArg}:fontsize=36:fontcolor=0x12352E:x=(w-text_w)/2:y=190,` +
      `drawtext=text='${escapeDrawtext(word)}'${fontArg}:fontsize=64:fontcolor=0xF5D76E:x=(w-text_w)/2:y=250,` +
      `drawtext=text='Bundai'${fontArg}:fontsize=28:fontcolor=0x0E6B5C:x=w-text_w-36:y=28[top]`,
    `[botbg]drawtext=text='${escapeDrawtext(english)}'${fontArg}:fontsize=34:fontcolor=white:x=(w-text_w)/2:y=60,` +
      `drawtext=text='${escapeDrawtext(options.card.hiragana || '')}'${fontArg}:fontsize=26:fontcolor=0xDDDDDD:x=(w-text_w)/2:y=120,` +
      `drawtext=text='${escapeDrawtext(japanese)}'${fontArg}:fontsize=40:fontcolor=white:x=(w-text_w)/2:y=170,` +
      `drawtext=text='${escapeDrawtext(romaji)}'${fontArg}:fontsize=28:fontcolor=0xCCCCCC:x=(w-text_w)/2:y=240,` +
      `drawtext=text='${escapeDrawtext(highlight)}'${fontArg}:fontsize=36:fontcolor=0xF5D76E:x=(w-text_w)/2:y=300[bot]`,
    `[top][mid][bot]vstack=inputs=3,format=yuv420p[v]`,
  ].join(';');

  const runner = getFfmpegRunner();
  await runner.run(
    'ffmpeg',
    [
      '-y',
      '-ss',
      options.startSeconds.toFixed(3),
      '-stream_loop',
      '-1',
      '-i',
      options.sourcePath,
      '-t',
      duration.toFixed(3),
      '-filter_complex',
      filter,
      '-map',
      '[v]',
      '-map',
      '0:a?',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-r',
      String(FPS),
      '-c:a',
      'aac',
      '-shortest',
      '-movflags',
      '+faststart',
      options.outputPath,
    ],
    {
      timeoutMs: env.FFMPEG_TIMEOUT_MS,
      ...(options.signal ? { signal: options.signal } : {}),
    },
  );
}

export const BUNDAI_TEMPLATE = {
  width: WIDTH,
  height: HEIGHT,
  fps: FPS,
  topPx: TOP,
  midPx: MID,
  botPx: BOT,
  targetDurationSeconds: 30,
  maxClips: 5,
} as const;
