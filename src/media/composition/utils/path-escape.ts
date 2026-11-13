import path from 'node:path';

/**
 * Escape a filesystem path for FFmpeg filter arguments (subtitles/ass filters).
 * Never interpolate unsanitized user filter expressions — only escape concrete paths.
 */
export function escapeFfmpegFilterPath(filePath: string): string {
  const normalized = path.resolve(filePath).replace(/\\/g, '/');
  return normalized
    .replace(/\\/g, '/')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'")
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

/** Hex color #RRGGBB → ASS &HBBGGRR& style used by force_style. */
export function hexToAssPrimaryColour(hex: string): string {
  const clean = hex.replace(/^#/, '');
  const r = clean.slice(0, 2);
  const g = clean.slice(2, 4);
  const b = clean.slice(4, 6);
  return `&H00${b}${g}${r}&`.toUpperCase();
}
