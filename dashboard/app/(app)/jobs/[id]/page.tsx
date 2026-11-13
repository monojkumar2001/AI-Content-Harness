'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { cancelJob, getJobLogs, getWorkflow, retryJob } from '@/lib/api/jobs';
import { listAssetsByJob } from '@/lib/api/assets';
import { getProject } from '@/lib/api/projects';
import { listReviews } from '@/lib/api/reviews';
import { userFacingMessage } from '@/lib/api/errors';
import { useAuth } from '@/lib/auth/auth-context';
import { roleHasPermission } from '@/lib/permissions';
import {
  TERMINAL_JOB_STATUSES,
  type Asset,
  type Project,
  type Review,
  type WorkflowLog,
  type WorkflowSnapshot,
} from '@/lib/types';
import { usePolling } from '@/hooks/usePolling';
import { useToast } from '@/hooks/useToast';
import { AssetGallery } from '@/components/assets/AssetGallery';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Spinner } from '@/components/ui/Spinner';
import { JobStatusBadge } from '@/components/ui/StatusBadge';

const POLL_MS = Number(process.env.NEXT_PUBLIC_JOB_POLL_INTERVAL_MS ?? 2500);

export default function JobDetailPage() {
  const params = useParams<{ id: string }>();
  const { handleAuthFailure } = useAuth();
  const { push } = useToast();
  const [workflow, setWorkflow] = useState<WorkflowSnapshot | null>(null);
  const [logs, setLogs] = useState<WorkflowLog[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [project, setProject] = useState<Project | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const nextWorkflow = await getWorkflow(params.id);
      const [nextLogs, nextAssets, nextReviews, nextProject] = await Promise.all([
        getJobLogs(params.id),
        listAssetsByJob(params.id),
        listReviews({ jobId: params.id, limit: 20 }),
        getProject(nextWorkflow.job.projectId),
      ]);
      setWorkflow(nextWorkflow);
      setLogs(nextLogs);
      setAssets(nextAssets);
      setReviews(nextReviews.items);
      setProject(nextProject);
      setError(null);
    } catch (err) {
      if (handleAuthFailure(err)) return;
      setError(userFacingMessage(err));
    } finally {
      setLoading(false);
    }
  }, [handleAuthFailure, params.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const terminal = workflow ? TERMINAL_JOB_STATUSES.includes(workflow.job.status) : true;
  usePolling(!terminal && !loading && !error, POLL_MS, load);

  const canManageJobs = roleHasPermission(project?.membershipRole, 'jobs.manage');
  const currentStep = useMemo(() => {
    if (!workflow) return null;
    return (
      workflow.steps.find((step) => step.status === 'processing') ??
      workflow.steps.find((step) => step.status === 'pending') ??
      null
    );
  }, [workflow]);

  async function onCancel() {
    if (!workflow || !canManageJobs) return;
    setBusy(true);
    try {
      await cancelJob(workflow.job.id);
      push('Job cancelled', 'success');
      await load();
    } catch (err) {
      if (handleAuthFailure(err)) return;
      push(userFacingMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function onRetry() {
    if (!workflow || !canManageJobs) return;
    setBusy(true);
    try {
      await retryJob(workflow.job.id);
      push('Job queued for retry', 'success');
      await load();
    } catch (err) {
      if (handleAuthFailure(err)) return;
      push(userFacingMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Spinner label="Loading job…" />;
  if (error) return <ErrorState message={error} />;
  if (!workflow) return <ErrorState message="Job not found." />;

  const { job } = workflow;
  const canCancel =
    canManageJobs && (job.status === 'pending' || job.status === 'queued' || job.status === 'processing');
  const canRetry = canManageJobs && job.status === 'failed';
  const finalVideos = assets.filter(
    (asset) =>
      asset.fileType === 'video' &&
      (asset.metadata?.kind === 'rendered_video' ||
        asset.filename.includes('final') ||
        asset.originalFilename.includes('final')),
  );

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">{job.title}</h1>
          <p className="page-subtitle">
            {job.topic} · <Link href={`/projects/${job.projectId}`}>Project</Link>
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          {canRetry ? (
            <Button disabled={busy} onClick={() => void onRetry()}>
              Retry
            </Button>
          ) : null}
          {canCancel ? (
            <Button variant="danger" disabled={busy} onClick={() => void onCancel()}>
              Cancel
            </Button>
          ) : null}
        </div>
      </div>

      <section className="panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
          <div>
            <div className="muted">Status</div>
            <JobStatusBadge status={job.status} />
          </div>
          <div>
            <div className="muted">Progress</div>
            <strong>
              {workflow.progress.percent}% ({workflow.progress.completedSteps}/
              {workflow.progress.totalSteps})
            </strong>
          </div>
          <div>
            <div className="muted">Current step</div>
            <strong>{currentStep?.stepName ?? '—'}</strong>
          </div>
        </div>
        <div className="progress" style={{ marginTop: '1rem' }}>
          <span style={{ width: `${workflow.progress.percent}%` }} />
        </div>
        {job.errorMessage ? <p className="field-error">{job.errorMessage}</p> : null}
      </section>

      <section className="panel">
        <h2 className="panel-title">Workflow steps</h2>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>#</th>
                <th>Step</th>
                <th>Status</th>
                <th>Attempts</th>
                <th>Error</th>
              </tr>
            </thead>
            <tbody>
              {workflow.steps.map((step) => (
                <tr key={step.id}>
                  <td>{step.stepOrder}</td>
                  <td>{step.stepName}</td>
                  <td>{step.status}</td>
                  <td>
                    {step.attempts}/{step.maxAttempts}
                  </td>
                  <td className="muted">{step.errorMessage ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <h2 className="panel-title">Workflow logs</h2>
        {logs.length === 0 ? (
          <EmptyState title="No logs yet" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Level</th>
                  <th>Step</th>
                  <th>Message</th>
                </tr>
              </thead>
              <tbody>
                {logs
                  .slice()
                  .reverse()
                  .slice(0, 40)
                  .map((log) => (
                    <tr key={log.id}>
                      <td className="muted">{new Date(log.createdAt).toLocaleString()}</td>
                      <td>{log.level}</td>
                      <td>{log.stepName}</td>
                      <td>{log.message}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel">
        <h2 className="panel-title">Generated assets</h2>
        <AssetGallery assets={assets} />
      </section>

      {finalVideos.length > 0 ? (
        <section className="panel">
          <h2 className="panel-title">Final rendered video</h2>
          <AssetGallery assets={finalVideos} />
        </section>
      ) : null}

      <section className="panel">
        <h2 className="panel-title">Reviews</h2>
        {reviews.length === 0 ? (
          <EmptyState title="No reviews for this job yet" />
        ) : (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '0.5rem' }}>
            {reviews.map((review) => (
              <li key={review.id}>
                <Link href={`/reviews/${review.id}`}>
                  v{review.version} · {review.status}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
