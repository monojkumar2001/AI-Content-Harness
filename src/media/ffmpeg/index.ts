export { FfmpegError, isRetryableFfmpegError } from './errors/ffmpeg.error.js';
export type {
  AssemblyClipInput,
  AssemblyRequest,
  AssemblyResult,
  AssemblyTarget,
  FfmpegBinaryStatus,
  FfmpegRunner,
  FfmpegRunResult,
  FitPolicy,
  ProbeResult,
} from './types/ffmpeg.types.js';
export { videoAssemblyService, VideoAssemblyService } from './services/assembly.service.js';
export {
  detectFfmpegAvailability,
  getCachedFfmpegAvailability,
  getFfmpegPublicStatus,
  resetFfmpegAvailabilityCacheForTests,
} from './services/ffmpeg-availability.service.js';
export { probeMedia } from './services/ffprobe.service.js';
export { generateSolidColorClip } from './services/color-clip.service.js';
export { generateStillImageClip } from './services/still-clip.service.js';
export {
  getFfmpegRunner,
  resetFfmpegRunnerForTests,
  setFfmpegRunnerForTests,
} from './utils/process-runner.js';
export {
  buildConcatDemuxerArgs,
  buildNormalizeArgs,
  buildColorClipArgs,
  toConcatListEntry,
} from './utils/command-builder.js';
export {
  rejectMockFixtures,
  sortAndValidateSceneOrder,
  assertPathInsideRoot,
} from './validation/input-validation.js';
export { validateAssembledOutput } from './validation/output-validation.js';
export {
  finalAssetsDir,
  ensureFinalAssetsDir,
  ensureAssemblyWorkDir,
  buildUniqueFinalFilename,
  resolveFinalWritePath,
  toStorageRelativePath,
  cleanupDir,
} from './storage/final-storage.js';
