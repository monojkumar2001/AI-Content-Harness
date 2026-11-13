import { AppError } from '../../core/errors/AppError.js';
import { getAssetById } from '../../database/repositories/asset.repository.js';
import {
  createContentReview,
  createContentReviewHistory,
  getContentReviewById,
  getContentReviewByJobAndAsset,
  getContentReviewHistory,
  getMaxReviewVersionForJob,
  listContentReviews,
  supersedeOpenReviewsForJob,
  updateContentReviewStatus,
  withReviewTransaction,
} from '../../database/repositories/content-review.repository.js';
import { getJobById } from '../../database/repositories/job.repository.js';
import { getProjectById } from '../../database/repositories/project.repository.js';
import type { ContentReviewRow, ContentReviewStatus } from '../../database/types.js';
import { assertUuid } from '../../utils/ids.js';
import { parseJson } from '../../utils/json.js';
import { createLog } from '../../database/repositories/workflow-log.repository.js';
import {
  assertJobAccess,
  assertProjectPermission,
  assertReviewAccess,
} from '../auth/authorization.service.js';
import { buildReviewPackage } from './review-package.service.js';
import { assertAllowedTransition } from './review-transitions.js';
import {
  approveReviewSchema,
  listReviewsQuerySchema,
  rejectReviewSchema,
  requestRevisionSchema,
} from './review.schemas.js';
import { serializeContentReview, serializeReviewHistory } from './review.serializer.js';

function assetMetadata(assetId: string): Record<string, unknown> {
  const asset = getAssetById(assetId);
  if (!asset || !asset.metadata) return {};
  return parseJson<Record<string, unknown>>(asset.metadata, {});
}

function assertRenderedAssetEligible(options: {
  projectId: string;
  jobId: string;
  renderedAssetId: string;
}): { assetId: string; metadata: Record<string, unknown> } {
  assertUuid(options.projectId, 'projectId');
  assertUuid(options.jobId, 'jobId');
  assertUuid(options.renderedAssetId, 'renderedAssetId');

  const project = getProjectById(options.projectId);
  if (!project) {
    throw new AppError(404, 'Project not found', { code: 'PROJECT_NOT_FOUND' });
  }
  const job = getJobById(options.jobId);
  if (!job) {
    throw new AppError(404, 'Job not found', { code: 'JOB_NOT_FOUND' });
  }
  if (job.project_id !== options.projectId) {
    throw new AppError(400, 'Job does not belong to project', {
      code: 'JOB_PROJECT_MISMATCH',
    });
  }

  const asset = getAssetById(options.renderedAssetId);
  if (!asset) {
    throw new AppError(404, 'Rendered asset not found', { code: 'ASSET_NOT_FOUND' });
  }
  if (asset.project_id !== options.projectId || asset.job_id !== options.jobId) {
    throw new AppError(403, 'Rendered asset does not belong to this project/job', {
      code: 'ASSET_OWNERSHIP_INVALID',
    });
  }
  if (asset.file_type !== 'video') {
    throw new AppError(400, 'Review requires a video asset', {
      code: 'INVALID_REVIEW_ASSET',
    });
  }

  const metadata = asset.metadata
    ? parseJson<Record<string, unknown>>(asset.metadata, {})
    : {};
  const role =
    typeof metadata.assetRole === 'string'
      ? metadata.assetRole
      : typeof metadata.asset_role === 'string'
        ? metadata.asset_role
        : null;
  if (role !== 'rendered_video') {
    throw new AppError(400, 'Only rendered_video assets can enter review', {
      code: 'INVALID_REVIEW_ASSET',
      details: { assetRole: role },
    });
  }
  if (metadata.isMockFixture === true || metadata.mockFixture === true) {
    throw new AppError(400, 'Mock fixture videos cannot be submitted for review', {
      code: 'MOCK_FIXTURE_NOT_REVIEWABLE',
    });
  }
  if (metadata.validationStatus && metadata.validationStatus !== 'valid') {
    throw new AppError(400, 'Rendered asset failed composition validation', {
      code: 'INVALID_REVIEW_ASSET',
      details: { validationStatus: metadata.validationStatus },
    });
  }

  return { assetId: asset.id, metadata };
}

function requirePending(review: ContentReviewRow): void {
  if (review.status !== 'pending_review') {
    throw new AppError(
      409,
      `Review is ${review.status} and cannot accept this transition`,
      { code: 'INVALID_REVIEW_TRANSITION', details: { status: review.status } },
    );
  }
}

export class ReviewService {
  /**
   * Idempotent: create pending review for a rendered asset, or return existing.
   * New asset versions supersede open prior reviews.
   * Recoverable failures should be caught by workflow callers.
   */
  ensureReviewForRenderedAsset(options: {
    projectId: string;
    jobId: string;
    renderedAssetId: string;
    actorId?: string | null;
  }): ReturnType<typeof serializeContentReview> {
    const { assetId } = assertRenderedAssetEligible(options);

    return withReviewTransaction((db) => {
      const existing = getContentReviewByJobAndAsset(options.jobId, assetId, db);
      if (existing) {
        return serializeContentReview(existing);
      }

      const nextVersion = getMaxReviewVersionForJob(options.jobId, db) + 1;
      supersedeOpenReviewsForJob(
        options.jobId,
        null,
        options.actorId ?? null,
        `Superseded by new rendered version ${nextVersion}`,
        db,
      );

      const review = createContentReview(
        {
          projectId: options.projectId,
          jobId: options.jobId,
          renderedAssetId: assetId,
          version: nextVersion,
          status: 'pending_review',
        },
        db,
      );
      createContentReviewHistory(
        {
          reviewId: review.id,
          action: 'created',
          previousStatus: null,
          newStatus: 'pending_review',
          notes: 'Review created after successful final render',
          actorId: options.actorId ?? 'system',
        },
        db,
      );

      return serializeContentReview(review);
    });
  }

  /**
   * Best-effort wrapper for workflow integration — never throws into the render step.
   */
  tryEnsureReviewForRenderedAsset(options: {
    projectId: string;
    jobId: string;
    renderedAssetId: string;
    stepName?: string;
  }): { ok: true; reviewId: string } | { ok: false; error: string; code?: string } {
    try {
      const review = this.ensureReviewForRenderedAsset(options);
      if (options.stepName) {
        createLog({
          jobId: options.jobId,
          stepName: options.stepName,
          level: 'info',
          message: 'content_review_ensured',
          metadata: {
            reviewId: review.id,
            version: review.version,
            renderedAssetId: review.renderedAssetId,
            status: review.status,
          },
        });
      }
      return { ok: true, reviewId: review.id };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const code =
        error instanceof AppError
          ? error.code
          : error && typeof error === 'object' && 'code' in error
            ? String((error as { code: unknown }).code)
            : 'REVIEW_ENSURE_FAILED';
      if (options.stepName) {
        createLog({
          jobId: options.jobId,
          stepName: options.stepName,
          level: 'warn',
          message: 'content_review_ensure_failed',
          metadata: { error: message, code, renderedAssetId: options.renderedAssetId },
        });
      }
      return { ok: false, error: message, code };
    }
  }

  list(rawQuery: unknown, userId: string) {
    const query = listReviewsQuerySchema.parse(rawQuery);
    if (query.projectId) {
      assertProjectPermission(query.projectId, userId, 'reviews.read');
    }
    if (query.jobId) {
      assertJobAccess(query.jobId, userId, 'reviews.read');
    }

    const { rows, total } = listContentReviews({
      ...(query.projectId ? { projectId: query.projectId } : {}),
      ...(query.jobId ? { jobId: query.jobId } : {}),
      ...(query.status ? { status: query.status } : {}),
      limit: query.limit,
      offset: query.offset,
    });

    // Without project/job filter, only return reviews for projects the user can access.
    const items = rows
      .filter((row) => {
        try {
          assertProjectPermission(row.project_id, userId, 'reviews.read');
          return true;
        } catch {
          return false;
        }
      })
      .map(serializeContentReview);

    return {
      items,
      total: query.projectId || query.jobId ? total : items.length,
      limit: query.limit,
      offset: query.offset,
    };
  }

  getById(reviewId: string, userId: string) {
    assertUuid(reviewId, 'reviewId');
    assertReviewAccess(reviewId, userId, 'reviews.read');
    const review = getContentReviewById(reviewId);
    if (!review) {
      throw new AppError(404, 'Review not found', { code: 'REVIEW_NOT_FOUND' });
    }

    const packageData = buildReviewPackage({
      projectId: review.project_id,
      jobId: review.job_id,
      renderedAssetId: review.rendered_asset_id,
    });
    const history = getContentReviewHistory(reviewId).map(serializeReviewHistory);
    const asset = getAssetById(review.rendered_asset_id);

    return {
      review: serializeContentReview(review),
      package: packageData,
      history,
      renderedAsset: asset
        ? {
            id: asset.id,
            filename: asset.filename,
            fileType: asset.file_type,
            mimeType: asset.mime_type,
            fileSize: asset.file_size,
            metadata: asset.metadata
              ? parseJson<Record<string, unknown>>(asset.metadata, {})
              : null,
            // Clients should use GET /api/assets/:assetId/file — never expose storage paths.
            fileUrl: `/api/assets/${asset.id}/file`,
          }
        : null,
      auth: {
        authenticated: true,
        note: 'Review actions use the verified authenticated user id; client-supplied actorId is ignored.',
      },
    };
  }

  getHistory(reviewId: string, userId: string) {
    assertUuid(reviewId, 'reviewId');
    assertReviewAccess(reviewId, userId, 'reviews.read');
    return getContentReviewHistory(reviewId).map(serializeReviewHistory);
  }

  private validateBeforeDecision(review: ContentReviewRow): void {
    requirePending(review);
    assertRenderedAssetEligible({
      projectId: review.project_id,
      jobId: review.job_id,
      renderedAssetId: review.rendered_asset_id,
    });
    const pkg = buildReviewPackage({
      projectId: review.project_id,
      jobId: review.job_id,
      renderedAssetId: review.rendered_asset_id,
    });
    if (!pkg.video.rendered.available) {
      throw new AppError(400, 'Review package is missing the rendered video', {
        code: 'INVALID_REVIEW_PACKAGE',
      });
    }
    if (pkg.video.isMockFixture) {
      throw new AppError(400, 'Mock fixture videos cannot be approved', {
        code: 'MOCK_FIXTURE_NOT_REVIEWABLE',
      });
    }
  }

  approve(reviewId: string, rawBody: unknown, authenticatedUserId: string) {
    assertUuid(reviewId, 'reviewId');
    assertReviewAccess(reviewId, authenticatedUserId, 'reviews.decide');
    const body = approveReviewSchema.parse(rawBody ?? {});
    // Ignore body.actorId — only verified identity is recorded.
    const actorId = authenticatedUserId;

    return withReviewTransaction((db) => {
      const review = getContentReviewById(reviewId, db);
      if (!review) {
        throw new AppError(404, 'Review not found', { code: 'REVIEW_NOT_FOUND' });
      }
      this.validateBeforeDecision(review);

      try {
        assertAllowedTransition(review.status, 'approved');
      } catch {
        throw new AppError(409, `Cannot approve review in status ${review.status}`, {
          code: 'INVALID_REVIEW_TRANSITION',
          details: { status: review.status },
        });
      }

      // Re-check inside the same IMMEDIATE transaction for concurrency.
      const fresh = getContentReviewById(reviewId, db);
      if (!fresh || fresh.status !== 'pending_review') {
        throw new AppError(409, 'Review is no longer pending', {
          code: 'INVALID_REVIEW_TRANSITION',
          details: { status: fresh?.status ?? null },
        });
      }

      const updated = updateContentReviewStatus(
        reviewId,
        {
          status: 'approved',
          reviewNotes: body.notes ?? null,
          reviewedBy: actorId,
          reviewedAt: new Date().toISOString(),
        },
        db,
      );
      createContentReviewHistory(
        {
          reviewId,
          action: 'approved',
          previousStatus: 'pending_review',
          newStatus: 'approved',
          notes: body.notes ?? 'Approved',
          actorId,
        },
        db,
      );

      createLog({
        jobId: updated.job_id,
        stepName: 'content_review',
        level: 'info',
        message: 'content_review_approved',
        metadata: {
          reviewId: updated.id,
          version: updated.version,
          renderedAssetId: updated.rendered_asset_id,
          // Editorial approval is not a legal/compliance certification.
          editorialOnly: true,
        },
      });

      return {
        review: serializeContentReview(updated),
        disclaimer:
          'Human approval is an editorial decision only. It does not certify legal compliance, copyright safety, medical accuracy, or platform policy compliance.',
      };
    });
  }

  reject(reviewId: string, rawBody: unknown, authenticatedUserId: string) {
    assertUuid(reviewId, 'reviewId');
    assertReviewAccess(reviewId, authenticatedUserId, 'reviews.decide');
    const body = rejectReviewSchema.parse(rawBody ?? {});
    const actorId = authenticatedUserId;

    return withReviewTransaction((db) => {
      const review = getContentReviewById(reviewId, db);
      if (!review) {
        throw new AppError(404, 'Review not found', { code: 'REVIEW_NOT_FOUND' });
      }
      this.validateBeforeDecision(review);

      try {
        assertAllowedTransition(review.status, 'rejected');
      } catch {
        throw new AppError(409, `Cannot reject review in status ${review.status}`, {
          code: 'INVALID_REVIEW_TRANSITION',
        });
      }

      const fresh = getContentReviewById(reviewId, db);
      if (!fresh || fresh.status !== 'pending_review') {
        throw new AppError(409, 'Review is no longer pending', {
          code: 'INVALID_REVIEW_TRANSITION',
        });
      }

      const updated = updateContentReviewStatus(
        reviewId,
        {
          status: 'rejected',
          reviewNotes: body.notes,
          reviewedBy: actorId,
          reviewedAt: new Date().toISOString(),
        },
        db,
      );
      createContentReviewHistory(
        {
          reviewId,
          action: 'rejected',
          previousStatus: 'pending_review',
          newStatus: 'rejected',
          notes: body.notes,
          actorId,
        },
        db,
      );

      createLog({
        jobId: updated.job_id,
        stepName: 'content_review',
        level: 'info',
        message: 'content_review_rejected',
        metadata: {
          reviewId: updated.id,
          version: updated.version,
          renderedAssetId: updated.rendered_asset_id,
        },
      });

      return { review: serializeContentReview(updated) };
    });
  }

  requestRevision(reviewId: string, rawBody: unknown, authenticatedUserId: string) {
    assertUuid(reviewId, 'reviewId');
    assertReviewAccess(reviewId, authenticatedUserId, 'reviews.request_revision');
    const body = requestRevisionSchema.parse(rawBody ?? {});
    const actorId = authenticatedUserId;

    return withReviewTransaction((db) => {
      const review = getContentReviewById(reviewId, db);
      if (!review) {
        throw new AppError(404, 'Review not found', { code: 'REVIEW_NOT_FOUND' });
      }
      this.validateBeforeDecision(review);

      try {
        assertAllowedTransition(review.status, 'revision_requested');
      } catch {
        throw new AppError(
          409,
          `Cannot request revision for review in status ${review.status}`,
          { code: 'INVALID_REVIEW_TRANSITION' },
        );
      }

      const fresh = getContentReviewById(reviewId, db);
      if (!fresh || fresh.status !== 'pending_review') {
        throw new AppError(409, 'Review is no longer pending', {
          code: 'INVALID_REVIEW_TRANSITION',
        });
      }

      const updated = updateContentReviewStatus(
        reviewId,
        {
          status: 'revision_requested',
          reviewNotes: body.notes,
          revisionInstructions: body.revisionInstructions ?? body.notes,
          reviewedBy: actorId,
          reviewedAt: new Date().toISOString(),
        },
        db,
      );
      createContentReviewHistory(
        {
          reviewId,
          action: 'revision_requested',
          previousStatus: 'pending_review',
          newStatus: 'revision_requested',
          notes: body.notes,
          actorId,
        },
        db,
      );

      createLog({
        jobId: updated.job_id,
        stepName: 'content_review',
        level: 'info',
        message: 'content_review_revision_requested',
        metadata: {
          reviewId: updated.id,
          version: updated.version,
          renderedAssetId: updated.rendered_asset_id,
          note: 'Revision requested; regeneration is manual via existing workflow retry — not automatic',
        },
      });

      return {
        review: serializeContentReview(updated),
        nextSteps:
          'Revision does not auto-regenerate content. Use the existing job retry/workflow controls to produce a new render, which will create a new review version.',
      };
    });
  }

  getJobReviewSummary(jobId: string, userId: string) {
    assertUuid(jobId, 'jobId');
    assertJobAccess(jobId, userId, 'reviews.read');
    const job = getJobById(jobId);
    if (!job) {
      throw new AppError(404, 'Job not found', { code: 'JOB_NOT_FOUND' });
    }
    const { rows } = listContentReviews({ jobId, limit: 50, offset: 0 });
    const latest = rows[0] ?? null;
    return {
      jobId,
      jobStatus: job.status,
      editorialStatus: (latest?.status ?? null) as ContentReviewStatus | null,
      latestReview: latest ? serializeContentReview(latest) : null,
      reviewCount: rows.length,
      note: 'Job execution status is independent of editorial review status.',
    };
  }
}

export const reviewService = new ReviewService();

/** Exported for tests */
export { assertRenderedAssetEligible, assetMetadata };
