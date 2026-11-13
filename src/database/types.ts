export const PIPELINE_TYPES = ['general', 'dental_asmr', 'custom', 'japanese-vocab'] as const;
export type PipelineType = (typeof PIPELINE_TYPES)[number];

export const PLATFORMS = ['youtube', 'facebook', 'instagram', 'other'] as const;
export type Platform = (typeof PLATFORMS)[number];

export const PROJECT_STATUSES = ['active', 'archived', 'draft'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const JOB_STATUSES = [
  'pending',
  'queued',
  'processing',
  'completed',
  'failed',
  'cancelled',
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const FILE_TYPES = ['image', 'video', 'audio', 'subtitle', 'other'] as const;
export type FileType = (typeof FILE_TYPES)[number];

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export const JOB_STEP_STATUSES = [
  'pending',
  'processing',
  'completed',
  'failed',
  'skipped',
] as const;
export type JobStepStatus = (typeof JOB_STEP_STATUSES)[number];

export const CONTENT_REVIEW_STATUSES = [
  'pending_review',
  'approved',
  'rejected',
  'revision_requested',
  'superseded',
] as const;
export type ContentReviewStatus = (typeof CONTENT_REVIEW_STATUSES)[number];

export const CONTENT_REVIEW_ACTIONS = [
  'created',
  'approved',
  'rejected',
  'revision_requested',
  'superseded',
] as const;
export type ContentReviewAction = (typeof CONTENT_REVIEW_ACTIONS)[number];

export interface ContentReviewRow {
  id: string;
  project_id: string;
  job_id: string;
  rendered_asset_id: string;
  version: number;
  status: ContentReviewStatus;
  review_notes: string | null;
  revision_instructions: string | null;
  reviewed_by: string | null;
  created_at: string;
  updated_at: string;
  reviewed_at: string | null;
}

export interface ContentReviewHistoryRow {
  id: string;
  review_id: string;
  action: ContentReviewAction;
  previous_status: ContentReviewStatus | null;
  new_status: ContentReviewStatus;
  notes: string | null;
  actor_id: string | null;
  created_at: string;
}

export interface JobStepRow {
  id: string;
  job_id: string;
  step_name: string;
  step_order: number;
  status: JobStepStatus;
  input_data: string | null;
  output_data: string | null;
  error_message: string | null;
  attempts: number;
  max_attempts: number;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export const USER_STATUSES = ['active', 'disabled'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const PROJECT_MEMBER_ROLES = ['owner', 'editor', 'reviewer'] as const;
export type ProjectMemberRole = (typeof PROJECT_MEMBER_ROLES)[number];

export interface ProjectRow {
  id: string;
  name: string;
  description: string | null;
  pipeline_type: PipelineType;
  platform: Platform;
  settings: string;
  status: ProjectStatus;
  owner_user_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface UserRow {
  id: string;
  email: string;
  email_normalized: string;
  password_hash: string;
  display_name: string;
  status: UserStatus;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
}

export interface AuthSessionRow {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
  last_seen_at: string;
  user_agent: string | null;
  ip_hash: string | null;
}

export interface ProjectMemberRow {
  id: string;
  project_id: string;
  user_id: string;
  role: ProjectMemberRole;
  created_at: string;
  updated_at: string;
}

export interface JobRow {
  id: string;
  project_id: string;
  title: string;
  topic: string;
  pipeline_type: PipelineType;
  status: JobStatus;
  input_data: string;
  output_data: string | null;
  error_message: string | null;
  progress: number;
  created_at: string;
  updated_at: string;
  started_at: string | null;
  completed_at: string | null;
}

export interface AssetRow {
  id: string;
  project_id: string;
  job_id: string | null;
  filename: string;
  original_filename: string;
  file_path: string;
  file_type: FileType;
  mime_type: string;
  file_size: number;
  metadata: string | null;
  created_at: string;
}

export interface WorkflowLogRow {
  id: string;
  job_id: string;
  step_name: string;
  level: LogLevel;
  message: string;
  metadata: string | null;
  created_at: string;
}

export const SUBTITLE_SEGMENT_SOURCES = ['uploaded_srt', 'embedded', 'job_cues'] as const;
export type SubtitleSegmentSource = (typeof SUBTITLE_SEGMENT_SOURCES)[number];

export interface SubtitleSegmentRow {
  id: string;
  project_id: string;
  asset_id: string;
  job_id: string | null;
  text: string;
  start_seconds: number;
  end_seconds: number;
  language: string | null;
  source: SubtitleSegmentSource;
  created_at: string;
}
