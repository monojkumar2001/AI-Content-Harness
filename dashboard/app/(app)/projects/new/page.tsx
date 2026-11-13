'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { createProject } from '@/lib/api/projects';
import { userFacingMessage } from '@/lib/api/errors';
import { useAuth } from '@/lib/auth/auth-context';
import { useToast } from '@/hooks/useToast';
import { ProjectForm, type ProjectFormValues } from '@/components/projects/ProjectForm';

export default function NewProjectPage() {
  const router = useRouter();
  const { handleAuthFailure } = useAuth();
  const { push } = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(values: ProjectFormValues) {
    setBusy(true);
    setError(null);
    try {
      const project = await createProject({
        name: values.name,
        description: values.description || null,
        pipelineType: values.pipelineType,
        platform: values.platform,
      });
      push('Project created', 'success');
      router.push(`/projects/${project.id}`);
    } catch (err) {
      if (handleAuthFailure(err)) return;
      setError(userFacingMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">New project</h1>
          <p className="page-subtitle">You become the owner of projects you create.</p>
        </div>
      </div>
      <section className="panel">
        <ProjectForm submitLabel="Create project" busy={busy} error={error} onSubmit={onSubmit} />
      </section>
    </>
  );
}
