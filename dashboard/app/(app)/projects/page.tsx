'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { listProjects } from '@/lib/api/projects';
import { userFacingMessage } from '@/lib/api/errors';
import { useAuth } from '@/lib/auth/auth-context';
import type { Project } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Spinner } from '@/components/ui/Spinner';
import { Badge } from '@/components/ui/Badge';

export default function ProjectsPage() {
  const { handleAuthFailure } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setProjects(await listProjects());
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
          <h1 className="page-title">Projects</h1>
          <p className="page-subtitle">Projects you own or belong to.</p>
        </div>
        <Link href="/projects/new">
          <Button>New project</Button>
        </Link>
      </div>

      <section className="panel">
        {projects.length === 0 ? (
          <EmptyState title="No projects" detail="Create a project to start producing content." />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Pipeline</th>
                  <th>Platform</th>
                  <th>Role</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {projects.map((project) => (
                  <tr key={project.id}>
                    <td>
                      <Link href={`/projects/${project.id}`}>{project.name}</Link>
                      {project.description ? (
                        <div className="muted" style={{ fontSize: '0.8rem' }}>
                          {project.description}
                        </div>
                      ) : null}
                    </td>
                    <td>{project.pipelineType}</td>
                    <td>{project.platform}</td>
                    <td>
                      <Badge>{project.membershipRole ?? 'member'}</Badge>
                    </td>
                    <td>{project.status}</td>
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
