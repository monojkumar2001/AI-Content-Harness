'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState, type FormEvent } from 'react';
import { createJob } from '@/lib/api/jobs';
import { listProjects } from '@/lib/api/projects';
import { userFacingMessage } from '@/lib/api/errors';
import { useAuth } from '@/lib/auth/auth-context';
import { roleHasPermission } from '@/lib/permissions';
import { PIPELINE_OPTIONS, type PipelineType, type Project } from '@/lib/types';
import { useToast } from '@/hooks/useToast';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import { Spinner } from '@/components/ui/Spinner';

function NewJobForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { handleAuthFailure } = useAuth();
  const { push } = useToast();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState(searchParams.get('projectId') ?? '');
  const [title, setTitle] = useState('');
  const [topic, setTopic] = useState('');
  const [pipelineType, setPipelineType] = useState<PipelineType>('general');
  const [language, setLanguage] = useState('en');
  const [durationSeconds, setDurationSeconds] = useState('30');
  const [voiceoverEnabled, setVoiceoverEnabled] = useState(true);
  const [subtitlesEnabled, setSubtitlesEnabled] = useState(true);
  const [backgroundMusicEnabled, setBackgroundMusicEnabled] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      try {
        const list = await listProjects();
        const manageable = list.filter((project) =>
          roleHasPermission(project.membershipRole, 'jobs.manage'),
        );
        setProjects(manageable);
        if (!projectId && manageable[0]) {
          setProjectId(manageable[0].id);
          setPipelineType(manageable[0].pipelineType);
        } else if (projectId) {
          const selected = manageable.find((project) => project.id === projectId);
          if (selected) setPipelineType(selected.pipelineType);
        }
      } catch (err) {
        if (handleAuthFailure(err)) return;
        setError(userFacingMessage(err));
      } finally {
        setLoading(false);
      }
    })();
  }, [handleAuthFailure, projectId]);

  function validate(): boolean {
    const next: Record<string, string> = {};
    if (!projectId) next.projectId = 'Select a project.';
    if (!title.trim()) next.title = 'Title is required.';
    if (!topic.trim()) next.topic = 'Topic is required.';
    const duration = Number(durationSeconds);
    if (!Number.isFinite(duration) || duration < 1 || duration > 180) {
      next.durationSeconds = 'Duration must be between 1 and 180 seconds.';
    }
    setFieldErrors(next);
    return Object.keys(next).length === 0;
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!validate()) return;
    setBusy(true);
    try {
      const job = await createJob({
        projectId,
        title: title.trim(),
        topic: topic.trim(),
        pipelineType,
        inputData: {
          language: language.trim() || 'en',
          durationSeconds: Number(durationSeconds),
          voiceoverEnabled,
          subtitlesEnabled,
          backgroundMusicEnabled,
        },
      });
      push('Job created and queued', 'success');
      router.push(`/jobs/${job.id}`);
    } catch (err) {
      if (handleAuthFailure(err)) return;
      setError(userFacingMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Spinner />;
  if (error && projects.length === 0) return <ErrorState message={error} />;

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">New job</h1>
          <p className="page-subtitle">
            Only backend-supported fields are sent. Unsupported parameters are not invented.
          </p>
        </div>
      </div>
      <section className="panel">
        {projects.length === 0 ? (
          <ErrorState message="No projects where you can manage jobs. Create a project or ask an owner for editor access." />
        ) : (
          <form className="auth-form" onSubmit={(event) => void onSubmit(event)} noValidate>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="job-project">Project</label>
                <select
                  id="job-project"
                  value={projectId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setProjectId(nextId);
                    const selected = projects.find((project) => project.id === nextId);
                    if (selected) setPipelineType(selected.pipelineType);
                  }}
                >
                  {projects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                    </option>
                  ))}
                </select>
                {fieldErrors.projectId ? (
                  <span className="field-error">{fieldErrors.projectId}</span>
                ) : null}
              </div>
              <div className="field">
                <label htmlFor="job-pipeline">Pipeline</label>
                <select
                  id="job-pipeline"
                  value={pipelineType}
                  onChange={(e) => setPipelineType(e.target.value as PipelineType)}
                >
                  {PIPELINE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="job-title">Title</label>
                <input id="job-title" value={title} onChange={(e) => setTitle(e.target.value)} />
                {fieldErrors.title ? <span className="field-error">{fieldErrors.title}</span> : null}
              </div>
              <div className="field">
                <label htmlFor="job-topic">Topic</label>
                <input id="job-topic" value={topic} onChange={(e) => setTopic(e.target.value)} />
                {fieldErrors.topic ? <span className="field-error">{fieldErrors.topic}</span> : null}
              </div>
              <div className="field">
                <label htmlFor="job-language">Language</label>
                <input
                  id="job-language"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  placeholder="en"
                />
              </div>
              <div className="field">
                <label htmlFor="job-duration">Duration (seconds)</label>
                <input
                  id="job-duration"
                  type="number"
                  min={1}
                  max={180}
                  value={durationSeconds}
                  onChange={(e) => setDurationSeconds(e.target.value)}
                />
                {fieldErrors.durationSeconds ? (
                  <span className="field-error">{fieldErrors.durationSeconds}</span>
                ) : null}
              </div>
            </div>
            <div className="form-grid">
              <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: '0.55rem' }}>
                <input
                  type="checkbox"
                  checked={voiceoverEnabled}
                  onChange={(e) => setVoiceoverEnabled(e.target.checked)}
                />
                Voiceover enabled
              </label>
              <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: '0.55rem' }}>
                <input
                  type="checkbox"
                  checked={subtitlesEnabled}
                  onChange={(e) => setSubtitlesEnabled(e.target.checked)}
                />
                Subtitles enabled
              </label>
              <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: '0.55rem' }}>
                <input
                  type="checkbox"
                  checked={backgroundMusicEnabled}
                  onChange={(e) => setBackgroundMusicEnabled(e.target.checked)}
                />
                Background music enabled
              </label>
            </div>
            {error ? (
              <p className="field-error" role="alert">
                {error}
              </p>
            ) : null}
            <Button type="submit" disabled={busy}>
              {busy ? 'Creating…' : 'Create job'}
            </Button>
          </form>
        )}
      </section>
    </>
  );
}

export default function NewJobPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <NewJobForm />
    </Suspense>
  );
}
