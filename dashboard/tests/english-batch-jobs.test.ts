import { describe, expect, it } from 'vitest';
import {
  ENGLISH_BATCH_COUNT,
  buildEnglishBatchJobs,
  buildEnglishJobInput,
  isEnglishBatchPipeline,
} from '@/lib/jobs/english-batch';

describe('English batch job helpers', () => {
  it('marks general, custom, and dental as batch pipelines', () => {
    expect(isEnglishBatchPipeline('general')).toBe(true);
    expect(isEnglishBatchPipeline('custom')).toBe(true);
    expect(isEnglishBatchPipeline('dental_asmr')).toBe(true);
    expect(isEnglishBatchPipeline('japanese-vocab')).toBe(false);
  });

  it('builds 20 English jobs with numbered titles', () => {
    const jobs = buildEnglishBatchJobs({
      title: 'Tofiq Hosse Baby Fun',
      topic: 'toddler playtime',
    });
    expect(jobs).toHaveLength(ENGLISH_BATCH_COUNT);
    expect(jobs[0]).toEqual({
      title: 'Tofiq Hosse Baby Fun 01',
      topic: 'toddler playtime',
    });
    expect(jobs[19]?.title).toBe('Tofiq Hosse Baby Fun 20');
    expect(jobs[19]?.topic).toBe('toddler playtime');
  });

  it('uses the title as topic when the textarea is empty', () => {
    const jobs = buildEnglishBatchJobs({ title: 'Tofiq Hosse Baby Fun' });
    expect(jobs[0]?.topic).toBe('Tofiq Hosse Baby Fun');
  });

  it('always sends language en', () => {
    expect(
      buildEnglishJobInput({
        durationSeconds: 30,
        voiceoverEnabled: true,
        subtitlesEnabled: true,
        backgroundMusicEnabled: false,
      }),
    ).toMatchObject({ language: 'en', durationSeconds: 30 });
  });
});
