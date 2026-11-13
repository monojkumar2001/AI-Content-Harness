import type { Request, Response } from 'express';
import { requireAuthenticatedUser } from '../auth/auth.middleware.js';
import { reviewService } from './review.service.js';

export class ReviewController {
  list(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    const data = reviewService.list(req.query, auth.userId);
    res.json({ success: true, data });
  }

  getById(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    const reviewId = String(req.params.reviewId ?? '');
    const data = reviewService.getById(reviewId, auth.userId);
    res.json({ success: true, data });
  }

  getHistory(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    const reviewId = String(req.params.reviewId ?? '');
    const data = reviewService.getHistory(reviewId, auth.userId);
    res.json({ success: true, data });
  }

  approve(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    const reviewId = String(req.params.reviewId ?? '');
    const data = reviewService.approve(reviewId, req.body, auth.userId);
    res.json({ success: true, data });
  }

  reject(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    const reviewId = String(req.params.reviewId ?? '');
    const data = reviewService.reject(reviewId, req.body, auth.userId);
    res.json({ success: true, data });
  }

  requestRevision(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    const reviewId = String(req.params.reviewId ?? '');
    const data = reviewService.requestRevision(reviewId, req.body, auth.userId);
    res.json({ success: true, data });
  }

  getJobSummary(req: Request, res: Response): void {
    const auth = requireAuthenticatedUser(req);
    const jobId = String(req.params.jobId ?? '');
    const data = reviewService.getJobReviewSummary(jobId, auth.userId);
    res.json({ success: true, data });
  }
}

export const reviewController = new ReviewController();
