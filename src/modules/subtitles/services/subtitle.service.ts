import { subtitleGenerateInputSchema } from '../schemas/subtitle.schema.js';
import type {
  SubtitleCue,
  SubtitleDocument,
  SubtitleGenerateInput,
} from '../types/subtitle.types.js';
import { formatSrtTimestamp, formatVttTimestamp, splitReadableChunks } from '../utils/timing.js';
import {
  validateSubtitleCues,
  validateSubtitleDocumentContent,
} from '../validation/subtitle-validation.js';

function renderSrt(cues: SubtitleCue[]): string {
  return cues
    .map(
      (cue) =>
        `${cue.index}\n${formatSrtTimestamp(cue.startSec)} --> ${formatSrtTimestamp(cue.endSec)}\n${cue.text}\n`,
    )
    .join('\n');
}

function renderVtt(cues: SubtitleCue[]): string {
  const body = cues
    .map(
      (cue) =>
        `${formatVttTimestamp(cue.startSec)} --> ${formatVttTimestamp(cue.endSec)}\n${cue.text}\n`,
    )
    .join('\n');
  return `WEBVTT\n\n${body}`;
}

export class SubtitleService {
  generate(rawInput: SubtitleGenerateInput): SubtitleDocument {
    const input = subtitleGenerateInputSchema.parse(rawInput);

    // Scene numbering must be sequential and unique.
    const seen = new Set<number>();
    for (const [index, scene] of input.scenes.entries()) {
      if (seen.has(scene.sceneNumber)) {
        throw new Error(`Duplicate scene number ${scene.sceneNumber}`);
      }
      seen.add(scene.sceneNumber);
      if (scene.sceneNumber !== index + 1) {
        throw new Error(
          `Invalid scene ordering at index ${index}: expected ${index + 1}, got ${scene.sceneNumber}`,
        );
      }
    }

    const cues: SubtitleCue[] = [];
    let cursor = 0;
    let cueIndex = 1;
    let timingEstimated = true;

    for (const scene of input.scenes) {
      const chunks = splitReadableChunks(scene.text, input.maxCharsPerCue);
      if (chunks.length === 0) continue;

      const sceneStart = cursor;
      const sceneEnd = cursor + scene.durationSeconds;
      const words = scene.text.split(/\s+/).filter(Boolean).length;
      const readingSeconds = Math.max(
        scene.durationSeconds,
        (words / input.wordsPerMinute) * 60,
      );
      const usable = Math.min(scene.durationSeconds, readingSeconds);
      const slice = usable / chunks.length;

      for (const [i, chunk] of chunks.entries()) {
        const startSec = sceneStart + i * slice;
        const endSec = Math.min(sceneEnd, startSec + Math.max(0.8, slice));
        cues.push({
          index: cueIndex,
          startSec: Number(startSec.toFixed(3)),
          endSec: Number(endSec.toFixed(3)),
          text: chunk,
          sceneNumber: scene.sceneNumber,
          timingEstimated: true,
        });
        cueIndex += 1;
      }
      cursor = sceneEnd;
    }

    // Stretch last cue to total duration if short.
    if (cues.length > 0 && cues[cues.length - 1]!.endSec < input.totalDurationSeconds) {
      // keep estimated timing within scene bounds; do not force extend beyond scene end
    }

    validateSubtitleCues(cues, { totalDurationSeconds: input.totalDurationSeconds });
    const content =
      input.format === 'srt' ? renderSrt(cues) : renderVtt(cues);
    validateSubtitleDocumentContent(content, input.format);

    return {
      format: input.format,
      language: input.language,
      cues,
      content,
      timingEstimated,
      totalDurationSeconds: input.totalDurationSeconds,
    };
  }
}

export const subtitleService = new SubtitleService();
