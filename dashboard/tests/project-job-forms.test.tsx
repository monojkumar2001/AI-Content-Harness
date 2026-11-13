import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProjectForm } from '@/components/projects/ProjectForm';
import { clearSession } from '@/lib/auth/token-store';

afterEach(() => {
  cleanup();
  clearSession();
});

describe('project and job form validation', () => {
  it('validates project name', async () => {
    const onSubmit = vi.fn();
    render(<ProjectForm submitLabel="Create project" onSubmit={onSubmit} />);
    fireEvent.click(screen.getByRole('button', { name: /create project/i }));
    expect(await screen.findByText(/name is required/i)).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('submits a valid project payload', async () => {
    const onSubmit = vi.fn(async () => undefined);
    render(<ProjectForm submitLabel="Create project" onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText(/^name$/i), { target: { value: 'Clinic Reels' } });
    fireEvent.click(screen.getByRole('button', { name: /create project/i }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    const payload = onSubmit.mock.calls.at(0)?.at(0) as
      | { name: string; pipelineType: string; platform: string }
      | undefined;
    expect(payload).toMatchObject({
      name: 'Clinic Reels',
      pipelineType: 'general',
      platform: 'instagram',
    });
  });
});
