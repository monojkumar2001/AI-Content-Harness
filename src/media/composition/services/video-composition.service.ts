import { env } from '../../../config/env.js';
import { probeMedia } from '../../ffmpeg/services/ffprobe.service.js';
import { CompositionError } from '../errors/composition.error.js';
import { parseCompositionConfig } from '../schemas/composition-config.schema.js';
import type {
  CompositionConfig,
  CompositionConfigInput,
  CompositionRequest,
  CompositionResult,
} from '../types/composition.types.js';
import { cleanupCompositionDir } from '../storage/render-storage.js';
import { wrapFfmpegError } from '../utils/wrap-ffmpeg.js';
import { assertReadableMediaFile } from '../validation/source-validation.js';
import { validateRenderedOutput } from '../validation/output-validation.js';
import { mixAudioTracks, prepareMusicTrack } from './audio-mixing.service.js';
import { renderFinalMp4 } from './final-render.service.js';
import { validateSubtitleFile } from './subtitle-rendering.service.js';
import { assembleVoiceoverTrack } from './voiceover-assembly.service.js';

export class VideoCompositionService {
  async compose(request: CompositionRequest): Promise<CompositionResult> {
    const { config, sources, workDir, outputPath } = request;
    let cleaned = false;
    const cleanup = async () => {
      if (!cleaned) {
        cleaned = true;
        await cleanupCompositionDir(workDir).catch(() => undefined);
      }
    };

    try {
      if (request.signal?.aborted) {
        throw new CompositionError('CANCELLED', 'Composition cancelled before start', {
          retryable: false,
        });
      }

      await assertReadableMediaFile(sources.finalVideo.absolutePath, 'Final video');
      const videoProbe = await probeMedia(sources.finalVideo.absolutePath, {
        ...(request.signal ? { signal: request.signal } : {}),
      });
      if (!videoProbe.hasVideo || !(videoProbe.durationSeconds > 0)) {
        throw new CompositionError('INVALID_INPUT', 'Source final video is not a valid video', {
          retryable: false,
        });
      }

      // Align target resolution with actual source when not forcing re-encode scale
      const effectiveConfig: CompositionConfig = {
        ...config,
        targetResolution: {
          width: videoProbe.width ?? config.targetResolution.width,
          height: videoProbe.height ?? config.targetResolution.height,
        },
      };

      const voiceover = await assembleVoiceoverTrack({
        segments: sources.voiceoverSegments,
        config: effectiveConfig,
        workDir,
        videoDurationSeconds: videoProbe.durationSeconds,
        ...(request.signal ? { signal: request.signal } : {}),
      });

      if (
        effectiveConfig.voiceoverEnabled &&
        sources.voiceoverSegments.length === 0
      ) {
        throw new CompositionError(
          'MISSING_SOURCE',
          'Voiceover is enabled but no voiceover segments were found',
          { retryable: false },
        );
      }

      let musicPrepared: string | null = null;
      if (effectiveConfig.backgroundMusicEnabled) {
        if (!sources.music) {
          throw new CompositionError(
            'MISSING_SOURCE',
            'Background music is enabled but no music asset was provided',
            { retryable: false },
          );
        }
        musicPrepared = await prepareMusicTrack({
          musicPath: sources.music.absolutePath,
          workDir,
          durationSeconds: videoProbe.durationSeconds,
          sampleRate: effectiveConfig.audioSampleRate,
          fadeInSeconds: effectiveConfig.musicFadeInSeconds,
          fadeOutSeconds: effectiveConfig.musicFadeOutSeconds,
          loop: effectiveConfig.musicLoop,
          ...(request.signal ? { signal: request.signal } : {}),
        });
      }

      const mixedAudio = await mixAudioTracks(
        {
          voiceoverPath: voiceover?.trackPath ?? null,
          musicPath: musicPrepared,
          voiceoverVolume: effectiveConfig.voiceoverVolume,
          musicVolume: effectiveConfig.backgroundMusicVolume,
          musicFadeInSeconds: effectiveConfig.musicFadeInSeconds,
          musicFadeOutSeconds: effectiveConfig.musicFadeOutSeconds,
          audioFadeOutSeconds: effectiveConfig.audioFadeOutSeconds,
          durationSeconds: videoProbe.durationSeconds,
          sampleRate: effectiveConfig.audioSampleRate,
          duckingEnabled: effectiveConfig.audioDuckingEnabled,
          duckingThreshold: effectiveConfig.duckingThreshold,
          duckingRatio: effectiveConfig.duckingRatio,
          duckingAttackMs: effectiveConfig.duckingAttackMs,
          duckingReleaseMs: effectiveConfig.duckingReleaseMs,
        },
        workDir,
        request.signal,
      );

      let subtitlePath: string | null = null;
      let subtitleFormat: 'srt' | 'vtt' | null = null;
      if (
        effectiveConfig.subtitlesEnabled &&
        effectiveConfig.subtitleMode !== 'omit'
      ) {
        if (!sources.subtitles) {
          throw new CompositionError(
            'MISSING_SOURCE',
            'Subtitles are enabled but no subtitle asset was provided',
            { retryable: false },
          );
        }
        await validateSubtitleFile({
          absolutePath: sources.subtitles.absolutePath,
          format: sources.subtitles.format,
          videoDurationSeconds: videoProbe.durationSeconds,
          config: effectiveConfig,
        });
        subtitlePath = sources.subtitles.absolutePath;
        subtitleFormat = sources.subtitles.format;
      }

      const expectAudio = Boolean(mixedAudio);
      const expectSubtitleStream =
        effectiveConfig.subtitlesEnabled && effectiveConfig.subtitleMode === 'embed';

      await renderFinalMp4({
        videoPath: sources.finalVideo.absolutePath,
        audioPath: mixedAudio,
        subtitlePath,
        subtitleFormat,
        config: effectiveConfig,
        outputPath,
        ...(request.signal ? { signal: request.signal } : {}),
      });

      const validated = await validateRenderedOutput({
        outputPath,
        config: effectiveConfig,
        expectAudio,
        expectSubtitleStream,
        ...(request.signal ? { signal: request.signal } : {}),
      });

      await cleanup();

      return {
        outputPath,
        fileSize: validated.fileSize,
        width: validated.width,
        height: validated.height,
        fps: validated.fps,
        durationSeconds: validated.durationSeconds,
        hasAudio: validated.hasAudio,
        hasSubtitleStream: validated.hasSubtitleStream,
        videoCodec: effectiveConfig.videoCodec,
        audioCodec: expectAudio ? effectiveConfig.audioCodec : null,
        sourceFinalVideoAssetId: sources.finalVideo.assetId,
        sourceVoiceoverAssetIds: voiceover?.assetIds ?? [],
        sourceMusicAssetId: sources.music?.assetId ?? null,
        sourceSubtitleAssetId: sources.subtitles?.assetId ?? null,
        voiceoverEnabled: effectiveConfig.voiceoverEnabled,
        musicEnabled: effectiveConfig.backgroundMusicEnabled,
        subtitlesEnabled:
          effectiveConfig.subtitlesEnabled && effectiveConfig.subtitleMode !== 'omit',
        subtitleMode: effectiveConfig.subtitleMode,
        renderTimestamp: new Date().toISOString(),
      };
    } catch (error) {
      await cleanup();
      wrapFfmpegError(error, 'Composition failed');
    }
  }
}

export const videoCompositionService = new VideoCompositionService();

export function resolveCompositionConfigFromEnv(overrides?: CompositionConfigInput) {
  return parseCompositionConfig(overrides ?? {}, {
    voiceoverVolume: env.COMPOSITION_DEFAULT_VOICEOVER_VOLUME,
    backgroundMusicVolume: env.COMPOSITION_DEFAULT_MUSIC_VOLUME,
    musicFadeInSeconds: env.COMPOSITION_MUSIC_FADE_IN_SECONDS,
    musicFadeOutSeconds: env.COMPOSITION_MUSIC_FADE_OUT_SECONDS,
    audioDuckingEnabled: env.COMPOSITION_AUDIO_DUCKING_ENABLED,
    subtitleMode: env.COMPOSITION_SUBTITLE_MODE,
    subtitleFontFile: env.COMPOSITION_SUBTITLE_FONT_FILE || null,
    subtitleFontSize: env.COMPOSITION_SUBTITLE_FONT_SIZE,
    outputQuality: env.COMPOSITION_OUTPUT_QUALITY,
  });
}
