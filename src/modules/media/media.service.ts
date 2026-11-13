import { getFfmpegPublicStatus } from '../../media/ffmpeg/index.js';
import { env } from '../../config/env.js';
import { getAssetsByJob } from '../../database/repositories/asset.repository.js';
import { getJobById } from '../../database/repositories/job.repository.js';
import { AppError } from '../../core/errors/AppError.js';
import { assertUuid } from '../../utils/ids.js';
import { parseJson } from '../../utils/json.js';

export class MediaService {
  async getAssemblyStatus() {
    const ffmpeg = await getFfmpegPublicStatus();
    return {
      ffmpeg,
      assembly: {
        defaultFormat: env.VIDEO_ASSEMBLY_DEFAULT_FORMAT,
        defaultCodec: env.VIDEO_ASSEMBLY_DEFAULT_CODEC,
        defaultPreset: env.VIDEO_ASSEMBLY_DEFAULT_PRESET,
        defaultCrf: env.VIDEO_ASSEMBLY_DEFAULT_CRF,
        defaultFps: env.VIDEO_ASSEMBLY_DEFAULT_FPS,
        defaultAspectRatio: env.VIDEO_ASSEMBLY_DEFAULT_ASPECT_RATIO,
        fitPolicy: env.VIDEO_ASSEMBLY_FIT_POLICY,
        maxConcurrentJobs: env.FFMPEG_MAX_CONCURRENT_JOBS,
        timeoutMs: env.FFMPEG_TIMEOUT_MS,
        maxOutputBytes: env.VIDEO_ASSEMBLY_MAX_OUTPUT_BYTES,
      },
      composition: {
        defaultVoiceoverVolume: env.COMPOSITION_DEFAULT_VOICEOVER_VOLUME,
        defaultMusicVolume: env.COMPOSITION_DEFAULT_MUSIC_VOLUME,
        musicFadeInSeconds: env.COMPOSITION_MUSIC_FADE_IN_SECONDS,
        musicFadeOutSeconds: env.COMPOSITION_MUSIC_FADE_OUT_SECONDS,
        audioDuckingEnabled: env.COMPOSITION_AUDIO_DUCKING_ENABLED,
        subtitleMode: env.COMPOSITION_SUBTITLE_MODE,
        subtitleFontConfigured: Boolean(env.COMPOSITION_SUBTITLE_FONT_FILE),
        subtitleFontSize: env.COMPOSITION_SUBTITLE_FONT_SIZE,
        outputQuality: env.COMPOSITION_OUTPUT_QUALITY,
        maxOutputBytes: env.COMPOSITION_MAX_OUTPUT_BYTES,
        maxConcurrentJobs: env.FFMPEG_MAX_CONCURRENT_JOBS,
      },
    };
  }

  getCompositionStatus(jobId: string) {
    assertUuid(jobId, 'jobId');
    const job = getJobById(jobId);
    if (!job) {
      throw new AppError(404, 'Job not found', { code: 'JOB_NOT_FOUND' });
    }

    const assets = getAssetsByJob(jobId);
    let rendered: Record<string, unknown> | null = null;
    let hasFinalVideo = false;
    let voiceoverSegmentCount = 0;
    let hasMusic = false;
    let hasSubtitles = false;

    for (const asset of assets) {
      const metadata = asset.metadata
        ? parseJson<Record<string, unknown>>(asset.metadata, {})
        : {};
      if (metadata.assetRole === 'rendered_video') {
        rendered = {
          assetId: asset.id,
          filename: asset.filename,
          fileSize: asset.file_size,
          width: metadata.width ?? null,
          height: metadata.height ?? null,
          durationSeconds: metadata.durationSeconds ?? null,
          voiceoverEnabled: metadata.voiceoverEnabled ?? null,
          musicEnabled: metadata.musicEnabled ?? null,
          subtitlesEnabled: metadata.subtitlesEnabled ?? null,
          subtitleMode: metadata.subtitleMode ?? null,
          sourceFinalVideoAssetId: metadata.sourceFinalVideoAssetId ?? null,
          sourceVoiceoverAssetIds: metadata.sourceVoiceoverAssetIds ?? [],
          sourceMusicAssetId: metadata.sourceMusicAssetId ?? null,
          sourceSubtitleAssetId: metadata.sourceSubtitleAssetId ?? null,
          renderTimestamp: metadata.renderTimestamp ?? null,
        };
      }
      if (metadata.assetRole === 'final_video') hasFinalVideo = true;
      if (metadata.assetRole === 'voiceover') voiceoverSegmentCount += 1;
      if (metadata.assetRole === 'background_music') hasMusic = true;
      if (metadata.assetRole === 'subtitles') hasSubtitles = true;
    }

    return {
      jobId,
      status: rendered ? 'rendered' : hasFinalVideo ? 'ready_to_render' : 'waiting_for_sources',
      hasFinalVideo,
      voiceoverSegmentCount,
      hasMusic,
      hasSubtitles,
      rendered,
    };
  }
}

export const mediaService = new MediaService();
