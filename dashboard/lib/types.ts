export type PipelineType = 'general' | 'dental_asmr' | 'custom' | 'japanese-vocab';
export type Platform = 'youtube' | 'facebook' | 'instagram' | 'other';
export type ProjectStatus = 'active' | 'archived' | 'draft';
export type ProjectRole = 'owner' | 'editor' | 'reviewer';
export type JobStatus =
  | 'pending'
  | 'queued'
  | 'processing'
  | 'completed'
  | 'failed'
  | 'cancelled';
export type ReviewStatus =
  | 'pending_review'
  | 'approved'
  | 'rejected'
  | 'revision_requested'
  | 'superseded';
export type AssetFileType = 'image' | 'video' | 'audio' | 'subtitle' | 'other';

export type ApiSuccess<T> = { success: true; data: T };
export type ApiErrorBody = {
  success: false;
  error: { code: string; message: string; details: unknown };
};

export type User = {
  id: string;
  email: string;
  displayName: string;
  status: 'active' | 'disabled';
  createdAt: string;
  lastLoginAt: string | null;
};

export type AuthSession = {
  user: User;
  token: string;
  expiresAt: string;
  tokenType: 'Bearer';
};

export type Project = {
  id: string;
  name: string;
  description: string | null;
  pipelineType: PipelineType;
  platform: Platform;
  settings: Record<string, unknown>;
  status: ProjectStatus;
  ownerUserId: string | null;
  membershipRole?: ProjectRole;
  createdAt: string;
  updatedAt: string;
};

export type ProjectMember = {
  userId: string;
  email?: string;
  role: ProjectRole;
  createdAt: string;
  updatedAt: string;
};

export type Job = {
  id: string;
  projectId: string;
  title: string;
  topic: string;
  pipelineType: PipelineType;
  status: JobStatus;
  inputData: Record<string, unknown>;
  outputData: Record<string, unknown> | null;
  errorMessage: string | null;
  progress: number;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  completedAt: string | null;
};

export type JobStep = {
  id: string;
  jobId: string;
  stepName: string;
  stepOrder: number;
  status: 'pending' | 'processing' | 'completed' | 'failed' | 'skipped';
  inputData: Record<string, unknown> | null;
  outputData: Record<string, unknown> | null;
  errorMessage: string | null;
  attempts: number;
  maxAttempts: number;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type WorkflowSnapshot = {
  job: Job;
  pipeline: {
    id: PipelineType;
    name: string;
    description: string;
    steps: string[];
  };
  progress: { completedSteps: number; totalSteps: number; percent: number };
  steps: JobStep[];
};

export type WorkflowLog = {
  id: string;
  jobId: string;
  stepName: string;
  level: 'debug' | 'info' | 'warn' | 'error';
  message: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
};

export type Asset = {
  id: string;
  projectId: string;
  jobId: string | null;
  filename: string;
  originalFilename: string;
  filePath: string;
  fileType: AssetFileType;
  mimeType: string;
  fileSize: number;
  metadata: Record<string, unknown> | null;
  createdAt: string;
};

export type Review = {
  id: string;
  projectId: string;
  jobId: string;
  renderedAssetId: string;
  version: number;
  status: ReviewStatus;
  reviewNotes: string | null;
  revisionInstructions: string | null;
  reviewedBy: string | null;
  createdAt: string;
  updatedAt: string;
  reviewedAt: string | null;
};

export type ReviewHistoryEntry = {
  id: string;
  reviewId: string;
  action: 'created' | 'approved' | 'rejected' | 'revision_requested' | 'superseded';
  previousStatus: ReviewStatus | null;
  newStatus: ReviewStatus;
  notes: string | null;
  actorId: string | null;
  createdAt: string;
};

export type ReviewAssetRef = {
  assetId: string;
  filename: string;
  fileType: string;
  mimeType: string;
  fileSize: number;
  metadata: Record<string, unknown> | null;
  available: true;
};

export type MissingAsset = { available: false; reason: string };

export type ReviewDetail = {
  review: Review;
  package: {
    video: {
      rendered: ReviewAssetRef | MissingAsset;
      durationSeconds: number | null;
      width: number | null;
      height: number | null;
      fps: number | null;
      hasAudio: boolean | null;
      hasSubtitleStream: boolean | null;
      subtitleMode: string | null;
      validationStatus: string | null;
      isMockFixture: boolean;
    };
    content: {
      title: string | null;
      topic: string | null;
      description: string | null;
      hashtags: string[] | null;
      script: string | null;
      scenePlan: unknown[] | null;
      sceneImages: ReviewAssetRef[];
      sceneVideos: ReviewAssetRef[];
    };
    audio: {
      voiceovers: ReviewAssetRef[];
      backgroundMusic: ReviewAssetRef | MissingAsset;
      voiceoverEnabled: boolean | null;
      musicEnabled: boolean | null;
    };
    subtitles: {
      asset: ReviewAssetRef | MissingAsset;
      format: string | null;
      subtitleMode: string | null;
      subtitlesEnabled: boolean | null;
    };
    warnings: string[];
  };
  history: ReviewHistoryEntry[];
  renderedAsset: {
    id: string;
    filename: string;
    fileType: string;
    mimeType: string;
    fileSize: number;
    metadata: Record<string, unknown> | null;
    fileUrl: string;
  } | null;
  auth: { authenticated: true; note: string };
};

export type ReviewListResponse = {
  items: Review[];
  total: number;
  limit: number;
  offset: number;
};

export const PIPELINE_OPTIONS: Array<{ value: PipelineType; label: string }> = [
  { value: 'general', label: 'General' },
  { value: 'dental_asmr', label: 'Dental ASMR' },
  { value: 'custom', label: 'Custom' },
  { value: 'japanese-vocab', label: 'Japanese vocab (Bundai)' },
];

export const PLATFORM_OPTIONS: Array<{ value: Platform; label: string }> = [
  { value: 'instagram', label: 'Instagram' },
  { value: 'youtube', label: 'YouTube' },
  { value: 'facebook', label: 'Facebook' },
  { value: 'other', label: 'Other' },
];

export const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = {
  pending_review: 'Pending review',
  approved: 'Approved',
  rejected: 'Rejected',
  revision_requested: 'Revision requested',
  superseded: 'Superseded',
};

export const TERMINAL_JOB_STATUSES: JobStatus[] = ['completed', 'failed', 'cancelled'];
