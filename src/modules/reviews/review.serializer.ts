import type {
  ContentReviewHistoryRow,
  ContentReviewRow,
} from '../../database/types.js';
import type { SerializedContentReview, SerializedReviewHistory } from './review.types.js';

export function serializeContentReview(row: ContentReviewRow): SerializedContentReview {
  return {
    id: row.id,
    projectId: row.project_id,
    jobId: row.job_id,
    renderedAssetId: row.rendered_asset_id,
    version: row.version,
    status: row.status,
    reviewNotes: row.review_notes,
    revisionInstructions: row.revision_instructions,
    reviewedBy: row.reviewed_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    reviewedAt: row.reviewed_at,
  };
}

export function serializeReviewHistory(
  row: ContentReviewHistoryRow,
): SerializedReviewHistory {
  return {
    id: row.id,
    reviewId: row.review_id,
    action: row.action,
    previousStatus: row.previous_status,
    newStatus: row.new_status,
    notes: row.notes,
    actorId: row.actor_id,
    createdAt: row.created_at,
  };
}
