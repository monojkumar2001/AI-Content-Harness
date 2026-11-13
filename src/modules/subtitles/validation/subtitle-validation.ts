import type { SubtitleCue, SubtitleFormat } from '../types/subtitle.types.js';

export class SubtitleValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SubtitleValidationError';
  }
}

export function validateSubtitleCues(
  cues: SubtitleCue[],
  options: { totalDurationSeconds: number },
): void {
  if (cues.length === 0) {
    throw new SubtitleValidationError('Subtitle document has no cues');
  }

  let previousEnd = -1;
  for (const cue of cues) {
    if (!cue.text.trim()) {
      throw new SubtitleValidationError(`Cue ${cue.index} has empty text`);
    }
    if (cue.startSec < 0 || cue.endSec <= cue.startSec) {
      throw new SubtitleValidationError(`Cue ${cue.index} has invalid timestamps`);
    }
    if (cue.startSec + 0.0001 < previousEnd) {
      throw new SubtitleValidationError(`Cue ${cue.index} overlaps previous cue`);
    }
    if (cue.endSec > options.totalDurationSeconds + 0.5) {
      throw new SubtitleValidationError(
        `Cue ${cue.index} ends after total duration ${options.totalDurationSeconds}s`,
      );
    }
    previousEnd = cue.endSec;
  }
}

export function validateSubtitleDocumentContent(
  content: string,
  format: SubtitleFormat,
): void {
  const trimmed = content.trim();
  if (!trimmed) {
    throw new SubtitleValidationError('Subtitle content is empty');
  }
  if (format === 'srt') {
    if (!/^\d+\s*\n\d{2}:\d{2}:\d{2},\d{3}\s+-->\s+\d{2}:\d{2}:\d{2},\d{3}/m.test(trimmed)) {
      throw new SubtitleValidationError('Invalid SRT syntax');
    }
  } else if (!trimmed.startsWith('WEBVTT')) {
    throw new SubtitleValidationError('Invalid WebVTT syntax: missing WEBVTT header');
  }
}
