'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { listJobs } from '@/lib/api/jobs';
import { userFacingMessage } from '@/lib/api/errors';
import { useAuth } from '@/lib/auth/auth-context';
import type { Job } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Spinner } from '@/components/ui/Spinner';
import { JobStatusBadge } from '@/components/ui/StatusBadge';

export default function JobsPage() {
  const { handleAuthFailure } = useAuth();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setJobs(await listJobs());
      setError(null);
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

  if (loading) return <Spinner />;
  if (error) return <ErrorState message={error} />;

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Jobs</h1>
          <p className="page-subtitle">Content generation workflows across your projects.</p>
        </div>
        <Link href="/jobs/new">
          <Button>New job</Button>
        </Link>
      </div>
      <section className="panel">
        {jobs.length === 0 ? (
          <EmptyState title="No jobs" detail="Create a job to start the pipeline." />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Pipeline</th>
                  <th>Status</th>
                  <th>Progress</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => (
                  <tr key={job.id}>
                    <td>
                      <Link href={`/jobs/${job.id}`}>{job.title}</Link>
                      <div className="muted" style={{ fontSize: '0.8rem' }}>
                        {job.topic}
                      </div>
                    </td>
                    <td>{job.pipelineType}</td>
                    <td>
                      <JobStatusBadge status={job.status} />
                    </td>
                    <td>
                      <div className="progress" style={{ marginBottom: '0.35rem' }}>
                        <span style={{ width: `${job.progress}%` }} />
                      </div>
                      {job.progress}%
                    </td>
                    <td className="muted">{new Date(job.updatedAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
