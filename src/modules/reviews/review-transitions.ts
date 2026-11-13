import type { ContentReviewAction, ContentReviewStatus } from '../../database/types.js';

const ALLOWED: Record<ContentReviewStatus, Partial<Record<ContentReviewStatus, ContentReviewAction>>> = {
  pending_review: {
    approved: 'approved',
    rejected: 'rejected',
    revision_requested: 'revision_requested',
    superseded: 'superseded',
  },
  revision_requested: {
    superseded: 'superseded',
  },
  approved: {},
  rejected: {},
  superseded: {},
};

export function getTransitionAction(
  from: ContentReviewStatus,
  to: ContentReviewStatus,
): ContentReviewAction | null {
  return ALLOWED[from][to] ?? null;
}

export function assertAllowedTransition(
  from: ContentReviewStatus,
  to: ContentReviewStatus,
): ContentReviewAction {
  const action = getTransitionAction(from, to);
  if (!action) {
    throw Object.assign(new Error(`Invalid review transition: ${from} → ${to}`), {
      code: 'INVALID_REVIEW_TRANSITION',
    });
  }
  return action;
}

export function isTerminalReviewStatus(status: ContentReviewStatus): boolean {
  return status === 'approved' || status === 'rejected' || status === 'superseded';
}
