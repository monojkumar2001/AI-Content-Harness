'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { listJobs } from '@/lib/api/jobs';
import { listProjects } from '@/lib/api/projects';
import { listReviews } from '@/lib/api/reviews';
import { userFacingMessage } from '@/lib/api/errors';
import { useAuth } from '@/lib/auth/auth-context';
import type { Job, Project, Review } from '@/lib/types';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Spinner } from '@/components/ui/Spinner';
import { JobStatusBadge, ReviewStatusBadge } from '@/components/ui/StatusBadge';
import { Button } from '@/components/ui/Button';

export default function DashboardPage() {
  const { handleAuthFailure } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [pendingReviews, setPendingReviews] = useState<Review[]>([]);
  const [approvedReviews, setApprovedReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [projectList, jobList, pending, approved] = await Promise.all([
        listProjects(),
        listJobs(),
        listReviews({ status: 'pending_review', limit: 8 }),
        listReviews({ status: 'approved', limit: 8 }),
      ]);
      setProjects(projectList);
      setJobs(jobList);
      setPendingReviews(pending.items);
      setApprovedReviews(approved.items);
    } catch (err) {
      if (handleAuthFailure(err)) return;
      setError(userFacingMessage(err));
    } finally {
      setLoading(false);
    }
  }, [handleAuthFailure]);

  useEffect(() => {
    void load();
  }, [load]);

  const stats = useMemo(() => {
    const processing = jobs.filter((job) => job.status === 'processing' || job.status === 'queued');
    const completed = jobs.filter((job) => job.status === 'completed');
    const recent = [...jobs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 6);
    return { processing, completed, recent };
  }, [jobs]);

  if (loading) return <Spinner label="Loading dashboard…" />;
  if (error) return <ErrorState message={error} />;

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Dashboard</h1>
          <p className="page-subtitle">Live counts from your accessible projects and jobs.</p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <Link href="/projects/new">
            <Button>New project</Button>
          </Link>
          <Link href="/jobs/new">
            <Button variant="secondary">New job</Button>
          </Link>
        </div>
      </div>

      <section className="stat-grid">
        <div className="stat-card">
          <div className="stat-label">Projects</div>
          <div className="stat-value">{projects.length}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Processing / queued</div>
          <div className="stat-value">{stats.processing.length}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Completed jobs</div>
          <div className="stat-value">{stats.completed.length}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Pending reviews</div>
          <div className="stat-value">{pendingReviews.length}</div>
        </div>
      </section>

      <section className="panel">
        <h2 className="panel-title">Recent jobs</h2>
        {stats.recent.length === 0 ? (
          <EmptyState title="No jobs yet" detail="Create a job from a project to start generation." />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Status</th>
                  <th>Progress</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {stats.recent.map((job) => (
                  <tr key={job.id}>
                    <td>
                      <Link href={`/jobs/${job.id}`}>{job.title}</Link>
                      <div className="muted" style={{ fontSize: '0.8rem' }}>
                        {job.topic}
                      </div>
                    </td>
                    <td>
                      <JobStatusBadge status={job.status} />
                    </td>
                    <td>{job.progress}%</td>
                    <td className="muted">{new Date(job.updatedAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem' }}>
        <section className="panel">
          <h2 className="panel-title">Pending reviews</h2>
          {pendingReviews.length === 0 ? (
            <EmptyState title="Nothing waiting" />
          ) : (
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '0.65rem' }}>
              {pendingReviews.map((review) => (
                <li key={review.id}>
                  <Link href={`/reviews/${review.id}`}>
                    Review v{review.version} · {review.jobId.slice(0, 8)}
                  </Link>
                  <div>
                    <ReviewStatusBadge status={review.status} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel">
          <h2 className="panel-title">Recently approved</h2>
          {approvedReviews.length === 0 ? (
            <EmptyState title="No approvals yet" />
          ) : (
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '0.65rem' }}>
              {approvedReviews.map((review) => (
                <li key={review.id}>
                  <Link href={`/reviews/${review.id}`}>
                    Review v{review.version} · {review.jobId.slice(0, 8)}
                  </Link>
                  <div className="muted" style={{ fontSize: '0.8rem' }}>
                    {review.reviewedAt
                      ? new Date(review.reviewedAt).toLocaleString()
                      : 'Approved'}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
