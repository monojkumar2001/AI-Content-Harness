export interface CueInput {
  text: string;
  startSeconds: number;
  endSeconds: number;
  assetId?: string;
}

function parseTimestamp(value: string): number {
  const parts = value.trim().replace(',', '.').split(':');
  if (parts.length === 3) {
    const [h, m, s] = parts;
    return Number(h) * 3600 + Number(m) * 60 + Number(s);
  }
  if (parts.length === 2) {
    const [m, s] = parts;
    return Number(m) * 60 + Number(s);
  }
  return Number(value);
}

export function parseSrt(content: string): CueInput[] {
  const blocks = content.replace(/\r/g, '').split(/\n\n+/);
  const cues: CueInput[] = [];
  for (const block of blocks) {
    const lines = block.split('\n').filter((line) => line.trim().length > 0);
    if (lines.length < 2) continue;
    const timeLine = lines.find((line) => line.includes('-->'));
    if (!timeLine) continue;
    const [startRaw, endRaw] = timeLine.split('-->');
    const startSeconds = parseTimestamp(startRaw ?? '0');
    const endSeconds = parseTimestamp(endRaw ?? '0');
    if (!Number.isFinite(startSeconds) || !Number.isFinite(endSeconds) || endSeconds <= startSeconds) {
      continue;
    }
    const text = lines
      .filter((line) => line !== timeLine && !/^\d+$/.test(line.trim()))
      .join(' ')
      .trim();
    if (!text) continue;
    cues.push({ text, startSeconds, endSeconds });
  }
  return cues;
}

export function parseJobCues(input: Record<string, unknown>): CueInput[] {
  const raw = input.cues ?? input.subtitleCues;
  if (!Array.isArray(raw)) return [];
  const cues: CueInput[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const text = typeof row.text === 'string' ? row.text.trim() : '';
    const startSeconds = Number(row.startSeconds ?? row.start_seconds);
    const endSeconds = Number(row.endSeconds ?? row.end_seconds);
    if (!text || !Number.isFinite(startSeconds) || !Number.isFinite(endSeconds)) continue;
    if (endSeconds <= startSeconds) continue;
    const cue: CueInput = { text, startSeconds, endSeconds };
    if (typeof row.assetId === 'string') {
      cue.assetId = row.assetId;
    }
    cues.push(cue);
  }
  return cues;
}
