export type SubtitleFormat = 'srt' | 'vtt';

export interface SubtitleCue {
  index: number;
  startSec: number;
  endSec: number;
  text: string;
  sceneNumber?: number;
  timingEstimated: boolean;
}

export interface SubtitleGenerateInput {
  language: string;
  format: SubtitleFormat;
  maxCharsPerCue: number;
  wordsPerMinute: number;
  totalDurationSeconds: number;
  scenes: Array<{
    sceneNumber: number;
    text: string;
    durationSeconds: number;
  }>;
}

export interface SubtitleDocument {
  format: SubtitleFormat;
  language: string;
  cues: SubtitleCue[];
  content: string;
  timingEstimated: boolean;
  totalDurationSeconds: number;
}
