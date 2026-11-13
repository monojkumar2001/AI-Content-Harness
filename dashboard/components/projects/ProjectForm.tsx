'use client';

import { useState, type FormEvent } from 'react';
import { PIPELINE_OPTIONS, PLATFORM_OPTIONS, type PipelineType, type Platform } from '@/lib/types';
import { Button } from '../ui/Button';

export type ProjectFormValues = {
  name: string;
  description: string;
  pipelineType: PipelineType;
  platform: Platform;
};

export function ProjectForm({
  initial,
  submitLabel,
  busy,
  error,
  onSubmit,
}: {
  initial?: Partial<ProjectFormValues>;
  submitLabel: string;
  busy?: boolean;
  error?: string | null;
  onSubmit: (values: ProjectFormValues) => Promise<void> | void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [pipelineType, setPipelineType] = useState<PipelineType>(initial?.pipelineType ?? 'general');
  const [platform, setPlatform] = useState<Platform>(initial?.platform ?? 'instagram');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  function validate(): boolean {
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = 'Name is required.';
    if (name.trim().length > 200) next.name = 'Name must be 200 characters or fewer.';
    setFieldErrors(next);
    return Object.keys(next).length === 0;
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!validate()) return;
    await onSubmit({
      name: name.trim(),
      description: description.trim(),
      pipelineType,
      platform,
    });
  }

  return (
    <form className="auth-form" onSubmit={(event) => void handleSubmit(event)} noValidate>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="project-name">Name</label>
          <input id="project-name" value={name} onChange={(e) => setName(e.target.value)} />
          {fieldErrors.name ? <span className="field-error">{fieldErrors.name}</span> : null}
        </div>
        <div className="field">
          <label htmlFor="project-pipeline">Pipeline</label>
          <select
            id="project-pipeline"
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
          <label htmlFor="project-platform">Platform</label>
          <select
            id="project-platform"
            value={platform}
            onChange={(e) => setPlatform(e.target.value as Platform)}
          >
            {PLATFORM_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field" style={{ gridColumn: '1 / -1' }}>
          <label htmlFor="project-description">Description</label>
          <textarea
            id="project-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
      </div>
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={busy}>
        {busy ? 'Saving…' : submitLabel}
      </Button>
    </form>
  );
}
