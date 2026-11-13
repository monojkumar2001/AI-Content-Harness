import { env } from '../../config/env.js';
import { getAssetsByJob } from '../../database/repositories/asset.repository.js';
import { getJobById } from '../../database/repositories/job.repository.js';
import { createLog } from '../../database/repositories/workflow-log.repository.js';
import { assetService } from '../../modules/assets/asset.service.js';
import { subtitleService } from '../../modules/subtitles/services/subtitle.service.js';
import type { SubtitleFormat } from '../../modules/subtitles/types/subtitle.types.js';
import { writeSubtitleAssetFile } from '../../providers/tts/storage/tts-storage.js';
import { parseJson } from '../../utils/json.js';
import type { WorkflowContext, WorkflowStepDefinition } from '../types/workflow.types.js';

interface SceneLike {
  scene_number: number;
  narration?: string;
  on_screen_text?: string;
  duration_seconds?: number;
}

function readScenes(context: WorkflowContext, sceneStepNames: string[]): SceneLike[] {
  for (const name of sceneStepNames) {
    const output = context.previousOutputs[name];
    if (!output) continue;
    const scenes = output.scenes;
    if (Array.isArray(scenes) && scenes.length > 0) {
      return scenes as SceneLike[];
    }
  }
  throw new Error('Scene plan output missing; cannot generate subtitles');
}

function findExistingSubtitle(jobId: string, format: SubtitleFormat) {
  for (const asset of getAssetsByJob(jobId)) {
    if (asset.file_type !== 'subtitle') continue;
    const metadata = asset.metadata
      ? parseJson<Record<string, unknown>>(asset.metadata, {})
      : {};
    if (metadata.format === format || metadata.subtitleFormat === format) {
      return {
        assetId: asset.id,
        filename: asset.filename,
        filePath: asset.file_path,
        format,
        reused: true as const,
      };
    }
  }
  return null;
}

function resolveSceneDuration(
  context: WorkflowContext,
  scene: SceneLike,
  videoStepNames: string[],
): number {
  for (const name of videoStepNames) {
    const videos = context.previousOutputs[name]?.videos;
    if (!Array.isArray(videos)) continue;
    const match = videos.find(
      (item) =>
        typeof item === 'object' &&
        item !== null &&
        (item as { sceneNumber?: number }).sceneNumber === scene.scene_number,
    ) as { durationSeconds?: number } | undefined;
    if (typeof match?.durationSeconds === 'number' && match.durationSeconds > 0) {
      return match.durationSeconds;
    }
  }
  if (typeof scene.duration_seconds === 'number' && scene.duration_seconds > 0) {
    return scene.duration_seconds;
  }
  return env.VIDEO_DEFAULT_DURATION_SECONDS;
}

function createSubtitleStep(
  stepName: string,
  options: {
    sceneStepNames: string[];
    scriptStepNames: string[];
    videoStepNames: string[];
  },
): WorkflowStepDefinition {
  return {
    name: stepName,
    async execute(context) {
      const latest = getJobById(context.job.id);
      if (latest?.status === 'cancelled' || context.cancellationRequested) {
        throw new Error('Job cancelled during subtitle generation');
      }

      const settings = parseJson<Record<string, unknown>>(context.project.settings, {});
      const formatsRaw = settings.subtitleFormats ?? context.inputData.subtitleFormats ?? ['srt'];
      const formats = (Array.isArray(formatsRaw) ? formatsRaw : [formatsRaw]).filter(
        (f): f is SubtitleFormat => f === 'srt' || f === 'vtt',
      );
      const uniqueFormats = [...new Set(formats.length > 0 ? formats : (['srt'] as SubtitleFormat[]))];

      const scenes = readScenes(context, options.sceneStepNames);
      let scriptText = '';
      for (const name of options.scriptStepNames) {
        const script = context.previousOutputs[name]?.script;
        if (typeof script === 'string' && script.trim()) {
          scriptText = script;
          break;
        }
      }

      const language =
        typeof settings.language === 'string' ? settings.language : env.TTS_DEFAULT_LANGUAGE;
      const maxChars =
        typeof settings.subtitleMaxChars === 'number'
          ? settings.subtitleMaxChars
          : env.SUBTITLE_MAX_CHARS_PER_CUE;
      const wpm =
        typeof settings.subtitleWordsPerMinute === 'number'
          ? settings.subtitleWordsPerMinute
          : env.SUBTITLE_WORDS_PER_MINUTE;

      const sceneInputs = scenes.map((scene) => {
        const text = (scene.narration ?? scriptText ?? scene.on_screen_text ?? '').trim();
        if (!text) {
          throw new Error(`Missing subtitle text for scene ${scene.scene_number}`);
        }
        return {
          sceneNumber: scene.scene_number,
          text,
          durationSeconds: resolveSceneDuration(context, scene, options.videoStepNames),
        };
      });

      const totalDurationSeconds = sceneInputs.reduce((sum, s) => sum + s.durationSeconds, 0);
      const generated: Array<Record<string, unknown>> = [];

      for (const format of uniqueFormats) {
        const existing = findExistingSubtitle(context.job.id, format);
        if (existing) {
          generated.push(existing);
          createLog({
            jobId: context.job.id,
            stepName,
            level: 'info',
            message: 'subtitle_reused',
            metadata: { format, assetId: existing.assetId },
          });
          continue;
        }

        const doc = subtitleService.generate({
          language,
          format,
          maxCharsPerCue: maxChars,
          wordsPerMinute: wpm,
          totalDurationSeconds,
          scenes: sceneInputs,
        });

        const filename = `subtitles-${format}-${Date.now()}.${format}`;
        const written = await writeSubtitleAssetFile({
          projectId: context.project.id,
          jobId: context.job.id,
          filename,
          contents: doc.content,
        });

        const asset = assetService.create({
          projectId: context.project.id,
          jobId: context.job.id,
          filename: written.filename,
          originalFilename: written.filename,
          filePath: written.relativePath,
          fileType: 'subtitle',
          mimeType: format === 'vtt' ? 'text/vtt' : 'application/x-subrip',
          fileSize: Buffer.byteLength(doc.content, 'utf8'),
          metadata: {
            assetRole: 'subtitles',
            format,
            language,
            cueCount: doc.cues.length,
            timingEstimated: doc.timingEstimated,
            totalDurationSeconds: doc.totalDurationSeconds,
            generationTimestamp: new Date().toISOString(),
            isMockFixture: false,
          },
        });

        generated.push({
          assetId: asset.id,
          filename: asset.filename,
          filePath: asset.filePath,
          format,
          reused: false,
          cueCount: doc.cues.length,
          timingEstimated: doc.timingEstimated,
        });

        createLog({
          jobId: context.job.id,
          stepName,
          level: 'info',
          message: 'subtitle_saved',
          metadata: { format, assetId: asset.id, cueCount: doc.cues.length },
        });
      }

      return {
        output: {
          subtitleCount: generated.length,
          subtitles: generated,
          totalDurationSeconds,
          timingEstimated: true,
        },
      };
    },
  };
}

export const generalSubtitleStep = createSubtitleStep('generate_subtitles', {
  sceneStepNames: ['generate_scene_plan_mock'],
  scriptStepNames: ['generate_script_mock'],
  videoStepNames: ['generate_scene_videos'],
});

export const dentalSubtitleStep = createSubtitleStep('generate_dental_subtitles', {
  sceneStepNames: ['generate_dental_scene_plan_mock'],
  scriptStepNames: ['generate_dental_script_mock'],
  videoStepNames: ['generate_dental_scene_videos'],
});
