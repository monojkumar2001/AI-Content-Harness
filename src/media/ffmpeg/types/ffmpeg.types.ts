export type FitPolicy = 'contain' | 'cover';

export interface FfmpegBinaryStatus {
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  /** Never expose absolute executable paths in public APIs. */
  ready: boolean;
}

export interface ProbeStream {
  codecType: 'video' | 'audio' | 'subtitle' | 'other';
  codecName: string | null;
  width: number | null;
  height: number | null;
  avgFrameRate: string | null;
  durationSeconds: number | null;
}

export interface ProbeResult {
  formatName: string | null;
  durationSeconds: number;
  sizeBytes: number;
  bitRate: number | null;
  streams: ProbeStream[];
  hasVideo: boolean;
  hasAudio: boolean;
  hasSubtitles: boolean;
  width: number | null;
  height: number | null;
  fps: number | null;
}

export interface AssemblyClipInput {
  sceneNumber: number;
  absolutePath: string;
  assetId: string;
  durationSeconds?: number | null;
  width?: number | null;
  height?: number | null;
  isMockFixture: boolean;
}

export interface AssemblyTarget {
  width: number;
  height: number;
  fps: number;
  codec: string;
  preset: string;
  crf: number;
  pixelFormat: string;
  fitPolicy: FitPolicy;
  format: 'mp4';
}

export interface AssemblyRequest {
  projectId: string;
  jobId: string;
  clips: AssemblyClipInput[];
  target?: Partial<AssemblyTarget>;
  workDir: string;
  outputPath: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface AssemblyResult {
  outputPath: string;
  width: number;
  height: number;
  fps: number;
  durationSeconds: number;
  fileSize: number;
  codec: string;
  format: 'mp4';
  sceneCount: number;
  sourceVideoAssetIds: string[];
  normalized: boolean;
  probe: ProbeResult;
}

export interface FfmpegRunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface FfmpegRunner {
  run(
    binary: 'ffmpeg' | 'ffprobe',
    args: string[],
    options?: { timeoutMs?: number; signal?: AbortSignal; cwd?: string },
  ): Promise<FfmpegRunResult>;
}
