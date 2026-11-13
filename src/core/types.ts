export type PipelineId = 'general' | 'dental-asmr' | 'custom' | 'japanese-vocab';

export type StepName =
  | 'script'
  | 'script_validation'
  | 'scene_breakdown'
  | 'image_prompts'
  | 'asset_import'
  | 'subtitles'
  | 'render'
  | 'quality_validation'
  | 'awaiting_approval'
  | 'export';

export type JobStatus =
  | 'queued'
  | 'running'
  | 'awaiting_approval'
  | 'exporting'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'paused';

export type StepStatus = 'pending' | 'running' | 'completed' | 'failed' | 'skipped';

export type ArtifactKind = 'original' | 'derived' | 'export';

export interface StepResult {
  output: unknown;
  progress?: number;
  artifactPaths?: Array<{ kind: ArtifactKind; path: string; metadata?: Record<string, unknown> }>;
}

export interface StepContext {
  jobId: string;
  pipelineId: PipelineId;
  topic: string;
  step: StepName;
  previousOutputs: Partial<Record<StepName, unknown>>;
  attempt: number;
}

export interface Pipeline {
  id: PipelineId;
  name: string;
  description: string;
  steps: StepName[];
  runStep(ctx: StepContext, step: StepName): Promise<StepResult>;
}

export interface ScriptScene {
  id: string;
  narration: string;
  visual: string;
  durationSec: number;
}

export interface ScriptDocument {
  title: string;
  hook: string;
  scenes: ScriptScene[];
  cta: string;
  style: string;
}

export interface ImagePrompt {
  sceneId: string;
  prompt: string;
  negativePrompt?: string;
}

export interface SubtitleCue {
  startSec: number;
  endSec: number;
  text: string;
}
