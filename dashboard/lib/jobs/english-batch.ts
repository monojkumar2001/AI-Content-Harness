import type { PipelineType } from '../types';

export const ENGLISH_BATCH_COUNT = 20;

export const ENGLISH_BATCH_PIPELINES: PipelineType[] = ['general', 'custom', 'dental_asmr'];

export function isEnglishBatchPipeline(pipelineType: PipelineType): boolean {
  return ENGLISH_BATCH_PIPELINES.includes(pipelineType);
}

export function buildEnglishJobInput(options: {
  durationSeconds: number;
  voiceoverEnabled: boolean;
  subtitlesEnabled: boolean;
  backgroundMusicEnabled: boolean;
  characterImageAssetId?: string | null;
}): Record<string, unknown> {
  const input: Record<string, unknown> = {
    language: 'en',
    durationSeconds: options.durationSeconds,
    voiceoverEnabled: options.voiceoverEnabled,
    subtitlesEnabled: options.subtitlesEnabled,
    backgroundMusicEnabled: options.backgroundMusicEnabled,
  };
  if (options.characterImageAssetId) {
    input.characterImageAssetId = options.characterImageAssetId;
  }
  return input;
}

export function buildEnglishBatchJobs(input: {
  title: string;
  topic?: string;
  count?: number;
}): Array<{ title: string; topic: string }> {
  const title = input.title.trim();
  const topic = (input.topic ?? '').trim() || title;
  const count = input.count ?? ENGLISH_BATCH_COUNT;
  return Array.from({ length: count }, (_, index) => {
    const n = String(index + 1).padStart(2, '0');
    return {
      title: `${title} ${n}`,
      topic,
    };
  });
}

export const PIPELINE_FILL_GUIDE: Record<
  PipelineType,
  { titleExample: string; topicExample: string; summary: string }
> = {
  general: {
    titleExample: 'Morning routine reel',
    topicExample: 'simple English morning routine tips',
    summary: 'Any English short-form topic: tips, stories, lists, or fun clips.',
  },
  custom: {
    titleExample: 'Tofiq Hosse Baby Fun',
    topicExample: 'toddler playtime with blocks, bubbles, and peekaboo',
    summary: 'Your own English topic. Write what the 30-second video should be about.',
  },
  dental_asmr: {
    titleExample: 'Gentle cleaning ASMR',
    topicExample: 'soft English dental cleaning sounds and calm clinic care',
    summary: 'English dental / clinic ASMR. Keep the topic about teeth, cleaning, or calm care.',
  },
  'japanese-vocab': {
    titleExample: 'Taberu vocab reel',
    topicExample: '食べる',
    summary: 'Japanese word only. Upload your own MP4 first, then fill romaji, meaning, and cues.',
  },
};
