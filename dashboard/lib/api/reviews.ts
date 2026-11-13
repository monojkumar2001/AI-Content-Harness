import type { Review, ReviewDetail, ReviewHistoryEntry, ReviewListResponse, ReviewStatus } from '../types';
import { apiRequest } from './client';

export function listReviews(params?: {
  projectId?: string;
  jobId?: string;
  status?: ReviewStatus;
  limit?: number;
  offset?: number;
}): Promise<ReviewListResponse> {
  const query = new URLSearchParams();
  if (params?.projectId) query.set('projectId', params.projectId);
  if (params?.jobId) query.set('jobId', params.jobId);
  if (params?.status) query.set('status', params.status);
  if (params?.limit !== undefined) query.set('limit', String(params.limit));
  if (params?.offset !== undefined) query.set('offset', String(params.offset));
  const qs = query.toString();
  return apiRequest<ReviewListResponse>(`/api/reviews${qs ? `?${qs}` : ''}`);
}

export function getReview(id: string): Promise<ReviewDetail> {
  return apiRequest<ReviewDetail>(`/api/reviews/${id}`);
}

export function getReviewHistory(id: string): Promise<ReviewHistoryEntry[]> {
  return apiRequest<ReviewHistoryEntry[]>(`/api/reviews/${id}/history`);
}

export function approveReview(
  id: string,
  input?: { notes?: string },
): Promise<{ review: Review; disclaimer: string }> {
  return apiRequest<{ review: Review; disclaimer: string }>(`/api/reviews/${id}/approve`, {
    method: 'POST',
    body: input ?? {},
  });
}

export function rejectReview(id: string, input: { notes: string }): Promise<{ review: Review }> {
  return apiRequest<{ review: Review }>(`/api/reviews/${id}/reject`, {
    method: 'POST',
    body: input,
  });
}

export function requestRevision(
  id: string,
  input: { notes: string; revisionInstructions?: string },
): Promise<{ review: Review; nextSteps: string }> {
  return apiRequest<{ review: Review; nextSteps: string }>(`/api/reviews/${id}/request-revision`, {
    method: 'POST',
    body: input,
  });
}
