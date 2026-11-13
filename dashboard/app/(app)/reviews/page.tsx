'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { listReviews } from '@/lib/api/reviews';
import { userFacingMessage } from '@/lib/api/errors';
import { useAuth } from '@/lib/auth/auth-context';
import { REVIEW_STATUS_LABELS, type Review, type ReviewStatus } from '@/lib/types';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Spinner } from '@/components/ui/Spinner';
import { ReviewStatusBadge } from '@/components/ui/StatusBadge';

const TABS: Array<{ value: ReviewStatus | 'all'; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'pending_review', label: REVIEW_STATUS_LABELS.pending_review },
  { value: 'approved', label: REVIEW_STATUS_LABELS.approved },
  { value: 'rejected', label: REVIEW_STATUS_LABELS.rejected },
  { value: 'revision_requested', label: REVIEW_STATUS_LABELS.revision_requested },
  { value: 'superseded', label: REVIEW_STATUS_LABELS.superseded },
];

export default function ReviewsPage() {
  const { handleAuthFailure } = useAuth();
  const [status, setStatus] = useState<ReviewStatus | 'all'>('pending_review');
  const [items, setItems] = useState<Review[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await listReviews({
        ...(status === 'all' ? {} : { status }),
        limit: 50,
      });
      setItems(response.items);
      setTotal(response.total);
      setError(null);
    } catch (err) {
      if (handleAuthFailure(err)) return;
      setError(userFacingMessage(err));
    } finally {
      setLoading(false);
    }
  }, [handleAuthFailure, status]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Review Center</h1>
          <p className="page-subtitle">Editorial decisions for rendered content packages.</p>
        </div>
      </div>

      <div className="tabs" role="tablist" aria-label="Review status filters">
        {TABS.map((tab) => (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={status === tab.value}
            className={`tab ${status === tab.value ? 'active' : ''}`}
            onClick={() => setStatus(tab.value)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <section className="panel">
        {loading ? <Spinner /> : null}
        {!loading && error ? <ErrorState message={error} /> : null}
        {!loading && !error && items.length === 0 ? (
          <EmptyState title="No reviews in this filter" />
        ) : null}
        {!loading && !error && items.length > 0 ? (
          <>
            <p className="muted" style={{ marginTop: 0 }}>
              Showing {items.length} of {total}
            </p>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Review</th>
                    <th>Status</th>
                    <th>Version</th>
                    <th>Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((review) => (
                    <tr key={review.id}>
                      <td>
                        <Link href={`/reviews/${review.id}`}>Open review</Link>
                        <div className="muted" style={{ fontSize: '0.8rem' }}>
                          Job {review.jobId.slice(0, 8)}…
                        </div>
                      </td>
                      <td>
                        <ReviewStatusBadge status={review.status} />
                      </td>
                      <td>v{review.version}</td>
                      <td className="muted">{new Date(review.updatedAt).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : null}
      </section>
    </>
  );
}
