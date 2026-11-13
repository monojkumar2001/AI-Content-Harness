'use client';

import { useState } from 'react';
import { approveReview, rejectReview, requestRevision } from '@/lib/api/reviews';
import { userFacingMessage } from '@/lib/api/errors';
import { useAuth } from '@/lib/auth/auth-context';
import { roleHasPermission } from '@/lib/permissions';
import type { ProjectRole, Review } from '@/lib/types';
import { useToast } from '@/hooks/useToast';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';

export function ReviewActions({
  review,
  membershipRole,
  onUpdated,
}: {
  review: Review;
  membershipRole?: ProjectRole;
  onUpdated: () => Promise<void> | void;
}) {
  const { handleAuthFailure } = useAuth();
  const { push } = useToast();
  const [busy, setBusy] = useState(false);
  const [confirmApprove, setConfirmApprove] = useState(false);
  const [rejectNotes, setRejectNotes] = useState('');
  const [revisionNotes, setRevisionNotes] = useState('');
  const [revisionInstructions, setRevisionInstructions] = useState('');
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [revisionError, setRevisionError] = useState<string | null>(null);

  const canDecide = roleHasPermission(membershipRole, 'reviews.decide');
  const canRequestRevision = roleHasPermission(membershipRole, 'reviews.request_revision');
  const actionable = review.status === 'pending_review';

  if (!actionable) {
    return <p className="muted">This review is {review.status.replaceAll('_', ' ')} and cannot be actioned.</p>;
  }

  async function runApprove() {
    if (busy) return;
    setBusy(true);
    try {
      const result = await approveReview(review.id);
      push(result.disclaimer || 'Review approved', 'success');
      setConfirmApprove(false);
      await onUpdated();
    } catch (err) {
      if (handleAuthFailure(err)) return;
      push(userFacingMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function runReject() {
    if (busy) return;
    if (!rejectNotes.trim()) {
      setRejectError('Rejection notes are required.');
      return;
    }
    setRejectError(null);
    setBusy(true);
    try {
      await rejectReview(review.id, { notes: rejectNotes.trim() });
      push('Review rejected', 'success');
      setRejectNotes('');
      await onUpdated();
    } catch (err) {
      if (handleAuthFailure(err)) return;
      push(userFacingMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function runRevision() {
    if (busy) return;
    if (!revisionNotes.trim()) {
      setRevisionError('Revision notes are required.');
      return;
    }
    setRevisionError(null);
    setBusy(true);
    try {
      const result = await requestRevision(review.id, {
        notes: revisionNotes.trim(),
        ...(revisionInstructions.trim()
          ? { revisionInstructions: revisionInstructions.trim() }
          : {}),
      });
      push(result.nextSteps || 'Revision requested', 'success');
      setRevisionNotes('');
      setRevisionInstructions('');
      await onUpdated();
    } catch (err) {
      if (handleAuthFailure(err)) return;
      push(userFacingMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: 'grid', gap: '1rem' }}>
      {canDecide ? (
        <div>
          <Button disabled={busy} onClick={() => setConfirmApprove(true)}>
            Approve
          </Button>
        </div>
      ) : null}

      {canDecide ? (
        <div className="panel" style={{ boxShadow: 'none' }}>
          <h3 className="panel-title">Reject</h3>
          <div className="field">
            <label htmlFor="reject-notes">Notes (required)</label>
            <textarea
              id="reject-notes"
              value={rejectNotes}
              onChange={(e) => setRejectNotes(e.target.value)}
            />
            {rejectError ? <span className="field-error">{rejectError}</span> : null}
          </div>
          <Button variant="danger" disabled={busy} onClick={() => void runReject()}>
            {busy ? 'Submitting…' : 'Reject review'}
          </Button>
        </div>
      ) : null}

      {canRequestRevision ? (
        <div className="panel" style={{ boxShadow: 'none' }}>
          <h3 className="panel-title">Request revision</h3>
          <div className="field">
            <label htmlFor="revision-notes">Notes (required)</label>
            <textarea
              id="revision-notes"
              value={revisionNotes}
              onChange={(e) => setRevisionNotes(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="revision-instructions">Instructions (optional)</label>
            <textarea
              id="revision-instructions"
              value={revisionInstructions}
              onChange={(e) => setRevisionInstructions(e.target.value)}
            />
            {revisionError ? <span className="field-error">{revisionError}</span> : null}
          </div>
          <Button variant="secondary" disabled={busy} onClick={() => void runRevision()}>
            {busy ? 'Submitting…' : 'Request revision'}
          </Button>
        </div>
      ) : null}

      {!canDecide && !canRequestRevision ? (
        <p className="muted">Your role cannot change this review.</p>
      ) : null}

      <ConfirmDialog
        open={confirmApprove}
        title="Approve this content?"
        message="Approval is final for this review version and requires an explicit confirmation."
        confirmLabel="Approve"
        busy={busy}
        onCancel={() => setConfirmApprove(false)}
        onConfirm={() => void runApprove()}
      />
    </div>
  );
}
