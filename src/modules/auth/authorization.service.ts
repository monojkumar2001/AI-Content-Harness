import { AppError } from '../../core/errors/AppError.js';
import { getAssetById } from '../../database/repositories/asset.repository.js';
import { getContentReviewById } from '../../database/repositories/content-review.repository.js';
import { getJobById } from '../../database/repositories/job.repository.js';
import { getProjectMember } from '../../database/repositories/project-member.repository.js';
import { getProjectById } from '../../database/repositories/project.repository.js';
import type { ProjectMemberRole } from '../../database/types.js';
import { assertUuid } from '../../utils/ids.js';
import { roleHasPermission, type ProjectPermission } from './permissions.js';

/**
 * Authorization helpers. Unowned/legacy projects and non-members yield 404
 * to avoid leaking resource existence across users.
 */
export function getMembershipOrThrow(
  projectId: string,
  userId: string,
): { role: ProjectMemberRole } {
  assertUuid(projectId, 'projectId');
  const project = getProjectById(projectId);
  if (!project) {
    throw new AppError(404, 'Project not found', { code: 'PROJECT_NOT_FOUND' });
  }
  const member = getProjectMember(projectId, userId);
  if (!member) {
    throw new AppError(404, 'Project not found', { code: 'PROJECT_NOT_FOUND' });
  }
  return { role: member.role };
}

export function assertProjectPermission(
  projectId: string,
  userId: string,
  permission: ProjectPermission,
): ProjectMemberRole {
  const { role } = getMembershipOrThrow(projectId, userId);
  if (!roleHasPermission(role, permission)) {
    throw new AppError(403, 'Forbidden', {
      code: 'FORBIDDEN',
      details: { permission },
    });
  }
  return role;
}

export function assertJobAccess(
  jobId: string,
  userId: string,
  permission: ProjectPermission,
): { jobId: string; projectId: string; role: ProjectMemberRole } {
  assertUuid(jobId, 'jobId');
  const job = getJobById(jobId);
  if (!job) {
    throw new AppError(404, 'Job not found', { code: 'JOB_NOT_FOUND' });
  }
  const role = assertProjectPermission(job.project_id, userId, permission);
  return { jobId: job.id, projectId: job.project_id, role };
}

export function assertAssetAccess(
  assetId: string,
  userId: string,
  permission: ProjectPermission = 'assets.read',
): { assetId: string; projectId: string; jobId: string | null; role: ProjectMemberRole } {
  assertUuid(assetId, 'assetId');
  const asset = getAssetById(assetId);
  if (!asset) {
    throw new AppError(404, 'Asset not found', { code: 'ASSET_NOT_FOUND' });
  }
  const role = assertProjectPermission(asset.project_id, userId, permission);
  return {
    assetId: asset.id,
    projectId: asset.project_id,
    jobId: asset.job_id,
    role,
  };
}

export function assertReviewAccess(
  reviewId: string,
  userId: string,
  permission: ProjectPermission,
): {
  reviewId: string;
  projectId: string;
  jobId: string;
  role: ProjectMemberRole;
} {
  assertUuid(reviewId, 'reviewId');
  const review = getContentReviewById(reviewId);
  if (!review) {
    throw new AppError(404, 'Review not found', { code: 'REVIEW_NOT_FOUND' });
  }
  const role = assertProjectPermission(review.project_id, userId, permission);
  return {
    reviewId: review.id,
    projectId: review.project_id,
    jobId: review.job_id,
    role,
  };
}
