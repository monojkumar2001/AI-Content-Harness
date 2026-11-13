export type SubtitleFormat = 'srt' | 'vtt';
export type SubtitleMode = 'burn' | 'embed' | 'omit';
export type SubtitlePosition = 'bottom' | 'top' | 'middle';
export type OutputQuality = 'draft' | 'standard' | 'high';
export type VoiceoverSyncStrategy = 'chronological_pad' | 'chronological_strict';
export type AspectRatio = '9:16' | '16:9' | '1:1';

export type CompositionConfigInput = Partial<{
  voiceoverEnabled: boolean;
  backgroundMusicEnabled: boolean;
  subtitlesEnabled: boolean;
  subtitleFormat: SubtitleFormat;
  subtitleMode: SubtitleMode;
  targetAspectRatio: AspectRatio;
  targetResolution: { width: number; height: number };
  targetFps: number;
  videoCodec: 'libx264' | 'h264';
  audioCodec: 'aac';
  outputFormat: 'mp4';
  audioSampleRate: 44100 | 48000;
  voiceoverVolume: number;
  backgroundMusicVolume: number;
  musicFadeInSeconds: number;
  musicFadeOutSeconds: number;
  audioFadeOutSeconds: number;
  musicLoop: boolean;
  audioDuckingEnabled: boolean;
  duckingThreshold: number;
  duckingRatio: number;
  duckingAttackMs: number;
  duckingReleaseMs: number;
  subtitleFontSize: number;
  subtitlePosition: SubtitlePosition;
  subtitleFontColor: string;
  subtitleBackground: boolean;
  subtitleFontFile: string | null;
  outputQuality: OutputQuality;
  voiceoverSyncStrategy: VoiceoverSyncStrategy;
}>;

export interface CompositionConfig {
  voiceoverEnabled: boolean;
  backgroundMusicEnabled: boolean;
  subtitlesEnabled: boolean;
  subtitleFormat: SubtitleFormat;
  subtitleMode: SubtitleMode;
  targetResolution: { width: number; height: number };
  targetAspectRatio: AspectRatio;
  targetFps: number;
  videoCodec: string;
  audioCodec: string;
  outputFormat: 'mp4';
  audioSampleRate: number;
  voiceoverVolume: number;
  backgroundMusicVolume: number;
  musicFadeInSeconds: number;
  musicFadeOutSeconds: number;
  audioFadeOutSeconds: number;
  musicLoop: boolean;
  audioDuckingEnabled: boolean;
  duckingThreshold: number;
  duckingRatio: number;
  duckingAttackMs: number;
  duckingReleaseMs: number;
  subtitleFontSize: number;
  subtitlePosition: SubtitlePosition;
  subtitleFontColor: string;
  subtitleBackground: boolean;
  subtitleFontFile: string | null;
  outputQuality: OutputQuality;
  voiceoverSyncStrategy: VoiceoverSyncStrategy;
  pixelFormat: string;
  crf: number;
  preset: string;
}

export interface VoiceoverSegmentRef {
  assetId: string;
  absolutePath: string;
  sceneNumber: number;
  segmentIndex: number;
  durationSeconds?: number;
}

export interface CompositionSourceAssets {
  finalVideo: {
    assetId: string;
    absolutePath: string;
  };
  voiceoverSegments: VoiceoverSegmentRef[];
  music: {
    assetId: string;
    absolutePath: string;
  } | null;
  subtitles: {
    assetId: string;
    absolutePath: string;
    format: SubtitleFormat;
  } | null;
}

export interface CompositionRequest {
  projectId: string;
  jobId: string;
  config: CompositionConfig;
  sources: CompositionSourceAssets;
  signal?: AbortSignal;
  workDir: string;
  outputPath: string;
}

export interface CompositionResult {
  outputPath: string;
  fileSize: number;
  width: number;
  height: number;
  fps: number;
  durationSeconds: number;
  hasAudio: boolean;
  hasSubtitleStream: boolean;
  videoCodec: string;
  audioCodec: string | null;
  sourceFinalVideoAssetId: string;
  sourceVoiceoverAssetIds: string[];
  sourceMusicAssetId: string | null;
  sourceSubtitleAssetId: string | null;
  voiceoverEnabled: boolean;
  musicEnabled: boolean;
  subtitlesEnabled: boolean;
  subtitleMode: SubtitleMode;
  renderTimestamp: string;
}

export interface AudioMixPlan {
  voiceoverPath: string | null;
  musicPath: string | null;
  voiceoverVolume: number;
  musicVolume: number;
  musicFadeInSeconds: number;
  musicFadeOutSeconds: number;
  audioFadeOutSeconds: number;
  durationSeconds: number;
  sampleRate: number;
  duckingEnabled: boolean;
  duckingThreshold: number;
  duckingRatio: number;
  duckingAttackMs: number;
  duckingReleaseMs: number;
}
