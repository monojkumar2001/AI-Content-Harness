export { CompositionError, isRetryableCompositionError } from './errors/composition.error.js';
export type {
  AspectRatio,
  AudioMixPlan,
  CompositionConfig,
  CompositionConfigInput,
  CompositionRequest,
  CompositionResult,
  CompositionSourceAssets,
  OutputQuality,
  SubtitleFormat,
  SubtitleMode,
  SubtitlePosition,
  VoiceoverSegmentRef,
  VoiceoverSyncStrategy,
} from './types/composition.types.js';
export {
  compositionConfigInputSchema,
  defaultCompositionConfig,
  parseCompositionConfig,
} from './schemas/composition-config.schema.js';
export {
  videoCompositionService,
  VideoCompositionService,
  resolveCompositionConfigFromEnv,
} from './services/video-composition.service.js';
export { assembleVoiceoverTrack } from './services/voiceover-assembly.service.js';
export { mixAudioTracks, prepareMusicTrack } from './services/audio-mixing.service.js';
export {
  validateSubtitleFile,
  buildBurnSubtitleVf,
} from './services/subtitle-rendering.service.js';
export { renderFinalMp4 } from './services/final-render.service.js';
export {
  sortAndValidateVoiceoverSegments,
  assertReadableMediaFile,
} from './validation/source-validation.js';
export { validateRenderedOutput } from './validation/output-validation.js';
export { textContainsBangla, assertBanglaFontAvailable } from './utils/bangla-font.js';
export { escapeFfmpegFilterPath, hexToAssPrimaryColour } from './utils/path-escape.js';
export {
  renderedAssetsDir,
  compositionWorkDir,
  buildUniqueRenderedFilename,
  ensureRenderedAssetsDir,
  ensureCompositionWorkDir,
  resolveRenderedWritePath,
  toStorageRelativePath,
  cleanupCompositionDir,
} from './storage/render-storage.js';
