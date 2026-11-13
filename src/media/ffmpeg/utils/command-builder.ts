import type { AssemblyTarget, FitPolicy } from '../types/ffmpeg.types.js';

export function buildScalePadFilter(
  width: number,
  height: number,
  fitPolicy: FitPolicy,
): string {
  if (fitPolicy === 'cover') {
    // Scale to cover, then center-crop — no stretch.
    return `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,fps=${'{FPS}'}`;
  }
  // contain: scale to fit, pad to target — no stretch.
  return `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${'{FPS}'}`;
}

export function buildNormalizeArgs(input: {
  inputPath: string;
  outputPath: string;
  target: AssemblyTarget;
}): string[] {
  const scale =
    input.target.fitPolicy === 'cover'
      ? `scale=${input.target.width}:${input.target.height}:force_original_aspect_ratio=increase,crop=${input.target.width}:${input.target.height}`
      : `scale=${input.target.width}:${input.target.height}:force_original_aspect_ratio=decrease,pad=${input.target.width}:${input.target.height}:(ow-iw)/2:(oh-ih)/2`;

  return [
    '-y',
    '-i',
    input.inputPath,
    '-an',
    '-vf',
    `${scale},setsar=1,fps=${input.target.fps},format=${input.target.pixelFormat}`,
    '-c:v',
    input.target.codec,
    '-preset',
    input.target.preset,
    '-crf',
    String(input.target.crf),
    '-movflags',
    '+faststart',
    input.outputPath,
  ];
}

export function buildConcatDemuxerArgs(input: {
  concatListPath: string;
  outputPath: string;
  copy: boolean;
  target: AssemblyTarget;
}): string[] {
  if (input.copy) {
    return [
      '-y',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      input.concatListPath,
      '-an',
      '-c',
      'copy',
      '-movflags',
      '+faststart',
      input.outputPath,
    ];
  }

  return [
    '-y',
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    input.concatListPath,
    '-an',
    '-c:v',
    input.target.codec,
    '-preset',
    input.target.preset,
    '-crf',
    String(input.target.crf),
    '-pix_fmt',
    input.target.pixelFormat,
    '-r',
    String(input.target.fps),
    '-movflags',
    '+faststart',
    input.outputPath,
  ];
}

export function buildColorClipArgs(input: {
  outputPath: string;
  width: number;
  height: number;
  durationSeconds: number;
  fps: number;
  color?: string;
}): string[] {
  const color = input.color ?? 'c=0x224466';
  return [
    '-y',
    '-f',
    'lavfi',
    '-i',
    `color=${color}:s=${input.width}x${input.height}:d=${input.durationSeconds}:r=${input.fps}`,
    '-an',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    '-t',
    String(input.durationSeconds),
    input.outputPath,
  ];
}

export function toConcatListEntry(absolutePath: string): string {
  // concat demuxer requires forward slashes and escaped single quotes.
  const normalized = absolutePath.replace(/\\/g, '/').replace(/'/g, "'\\''");
  return `file '${normalized}'`;
}
