import type { ContentReviewAction, ContentReviewStatus } from '../../database/types.js';

export interface ReviewAssetRef {
  assetId: string;
  filename: string;
  fileType: string;
  mimeType: string;
  fileSize: number;
  metadata: Record<string, unknown> | null;
  available: true;
}

export interface MissingReviewAsset {
  available: false;
  reason: string;
}

export type OptionalReviewAsset = ReviewAssetRef | MissingReviewAsset;

export interface ReviewPackage {
  video: {
    rendered: ReviewAssetRef | MissingReviewAsset;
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
    backgroundMusic: OptionalReviewAsset;
    voiceoverEnabled: boolean | null;
    musicEnabled: boolean | null;
  };
  subtitles: {
    asset: OptionalReviewAsset;
    format: string | null;
    subtitleMode: string | null;
    subtitlesEnabled: boolean | null;
  };
  warnings: string[];
}

export interface SerializedContentReview {
  id: string;
  projectId: string;
  jobId: string;
  renderedAssetId: string;
  version: number;
  status: ContentReviewStatus;
  reviewNotes: string | null;
  revisionInstructions: string | null;
  reviewedBy: string | null;
  createdAt: string;
  updatedAt: string;
  reviewedAt: string | null;
}

export interface SerializedReviewHistory {
  id: string;
  reviewId: string;
  action: ContentReviewAction;
  previousStatus: ContentReviewStatus | null;
  newStatus: ContentReviewStatus;
  notes: string | null;
  actorId: string | null;
  createdAt: string;
}
