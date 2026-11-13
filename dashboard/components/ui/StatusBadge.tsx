import type { JobStatus, ReviewStatus } from '@/lib/types';
import { REVIEW_STATUS_LABELS } from '@/lib/types';
import { Badge } from './Badge';

export function JobStatusBadge({ status }: { status: JobStatus }) {
  const tone =
    status === 'completed'
      ? 'success'
      : status === 'failed' || status === 'cancelled'
        ? 'danger'
        : status === 'processing' || status === 'queued'
          ? 'info'
          : 'warning';
  return <Badge tone={tone}>{status}</Badge>;
}

export function ReviewStatusBadge({ status }: { status: ReviewStatus }) {
  const tone =
    status === 'approved'
      ? 'success'
      : status === 'rejected'
        ? 'danger'
        : status === 'revision_requested'
          ? 'warning'
          : status === 'superseded'
            ? 'default'
            : 'info';
  return <Badge tone={tone}>{REVIEW_STATUS_LABELS[status]}</Badge>;
}
