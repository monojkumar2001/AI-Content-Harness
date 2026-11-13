'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  addMember,
  getProject,
  listMembers,
  removeMember,
  updateProject,
} from '@/lib/api/projects';
import { listJobsByProject } from '@/lib/api/jobs';
import { listAssetsByProject } from '@/lib/api/assets';
import { listProjectVideos } from '@/lib/api/videos';
import { userFacingMessage } from '@/lib/api/errors';
import { useAuth } from '@/lib/auth/auth-context';
import { roleHasPermission } from '@/lib/permissions';
import type { Asset, Job, Project, ProjectMember } from '@/lib/types';
import { useToast } from '@/hooks/useToast';
import { AssetGallery } from '@/components/assets/AssetGallery';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Spinner } from '@/components/ui/Spinner';
import { JobStatusBadge } from '@/components/ui/StatusBadge';
import { ProjectForm, type ProjectFormValues } from '@/components/projects/ProjectForm';
import { VideoUploadPanel } from '@/components/projects/VideoUploadPanel';

export default function ProjectDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { handleAuthFailure } = useAuth();
  const { push } = useToast();
  const [project, setProject] = useState<Project | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [videos, setVideos] = useState<Asset[]>([]);
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<'editor' | 'reviewer'>('editor');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [nextProject, nextJobs, nextAssets, nextVideos, nextMembers] = await Promise.all([
        getProject(params.id),
        listJobsByProject(params.id),
        listAssetsByProject(params.id),
        listProjectVideos(params.id).catch(() => [] as Asset[]),
        listMembers(params.id).catch(() => [] as ProjectMember[]),
      ]);
      setProject(nextProject);
      setJobs(nextJobs);
      setAssets(nextAssets);
      setVideos(nextVideos);
      setMembers(nextMembers);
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

  if (loading) return <Spinner />;
  if (error) return <ErrorState message={error} />;
  if (!project) return <ErrorState message="Project not found." />;

  const canManage = roleHasPermission(project.membershipRole, 'project.manage');
  const canMembers = roleHasPermission(project.membershipRole, 'project.members');
  const canJobs = roleHasPermission(project.membershipRole, 'jobs.manage');

  async function onSaveSettings(values: ProjectFormValues) {
    setBusy(true);
    try {
      const updated = await updateProject(project!.id, {
        name: values.name,
        description: values.description || null,
        pipelineType: values.pipelineType,
        platform: values.platform,
      });
      setProject(updated);
      push('Project updated', 'success');
    } catch (err) {
      if (handleAuthFailure(err)) return;
      push(userFacingMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function onAddMember(event: FormEvent) {
    event.preventDefault();
    if (!memberEmail.trim()) return;
    setBusy(true);
    try {
      await addMember(project!.id, { email: memberEmail.trim(), role: memberRole });
      setMemberEmail('');
      push('Member added', 'success');
      await load();
    } catch (err) {
      if (handleAuthFailure(err)) return;
      push(userFacingMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">{project.name}</h1>
          <p className="page-subtitle">
            {project.pipelineType} · {project.platform} · role {project.membershipRole ?? 'n/a'}
          </p>
        </div>
        {canJobs ? (
          <Link href={`/jobs/new?projectId=${project.id}`}>
            <Button>Create job</Button>
          </Link>
        ) : null}
      </div>

      <section className="panel">
        <h2 className="panel-title">Jobs</h2>
        {jobs.length === 0 ? (
          <EmptyState title="No jobs in this project" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Status</th>
                  <th>Progress</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => (
                  <tr key={job.id}>
                    <td>
                      <Link href={`/jobs/${job.id}`}>{job.title}</Link>
                    </td>
                    <td>
                      <JobStatusBadge status={job.status} />
                    </td>
                    <td>{job.progress}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <VideoUploadPanel
        projectId={project.id}
        videos={videos}
        canUpload={canJobs}
        onUploaded={load}
      />

      <section className="panel">
        <h2 className="panel-title">Assets</h2>
        <AssetGallery assets={assets} />
      </section>

      {canMembers ? (
        <section className="panel">
          <h2 className="panel-title">Members</h2>
          <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 1rem', display: 'grid', gap: '0.5rem' }}>
            {members.map((member) => (
              <li
                key={member.userId}
                style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem' }}
              >
                <span>
                  {member.email ?? member.userId} · {member.role}
                </span>
                {member.role !== 'owner' ? (
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() => {
                      void (async () => {
                        setBusy(true);
                        try {
                          await removeMember(project.id, member.userId);
                          await load();
                        } catch (err) {
                          if (handleAuthFailure(err)) return;
                          push(userFacingMessage(err), 'error');
                        } finally {
                          setBusy(false);
                        }
                      })();
                    }}
                  >
                    Remove
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
          <form className="form-grid" onSubmit={(event) => void onAddMember(event)}>
            <div className="field">
              <label htmlFor="member-email">Member email</label>
              <input
                id="member-email"
                type="email"
                value={memberEmail}
                onChange={(e) => setMemberEmail(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="member-role">Role</label>
              <select
                id="member-role"
                value={memberRole}
                onChange={(e) => setMemberRole(e.target.value as 'editor' | 'reviewer')}
              >
                <option value="editor">Editor</option>
                <option value="reviewer">Reviewer</option>
              </select>
            </div>
            <div>
              <Button type="submit" disabled={busy}>
                Add member
              </Button>
            </div>
          </form>
        </section>
      ) : null}

      {canManage ? (
        <section className="panel">
          <h2 className="panel-title">Settings</h2>
          <ProjectForm
            initial={{
              name: project.name,
              description: project.description ?? '',
              pipelineType: project.pipelineType,
              platform: project.platform,
            }}
            submitLabel="Save settings"
            busy={busy}
            onSubmit={onSaveSettings}
          />
        </section>
      ) : null}

      <div>
        <Button variant="ghost" onClick={() => router.push('/projects')}>
          Back to projects
        </Button>
      </div>
    </>
  );
}
