import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReviewActions } from '@/components/reviews/ReviewActions';
import { AuthProvider } from '@/lib/auth/auth-context';
import { ToastProvider } from '@/hooks/useToast';
import { clearSession, setSession } from '@/lib/auth/token-store';
import type { Review } from '@/lib/types';

const review: Review = {
  id: '11111111-1111-1111-1111-111111111111',
  projectId: '22222222-2222-2222-2222-222222222222',
  jobId: '33333333-3333-3333-3333-333333333333',
  renderedAssetId: '44444444-4444-4444-4444-444444444444',
  version: 1,
  status: 'pending_review',
  reviewNotes: null,
  revisionInstructions: null,
  reviewedBy: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  reviewedAt: null,
};

afterEach(() => {
  cleanup();
  clearSession();
  vi.unstubAllGlobals();
});

function renderActions(role: 'owner' | 'editor' | 'reviewer' = 'owner') {
  setSession('token', new Date(Date.now() + 60_000).toISOString());
  const onUpdated = vi.fn(async () => undefined);
  render(
    <AuthProvider>
      <ToastProvider>
        <ReviewActions review={review} membershipRole={role} onUpdated={onUpdated} />
      </ToastProvider>
    </AuthProvider>,
  );
  return { onUpdated };
}

describe('review actions', () => {
  it('requires confirmation before approve', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({
        success: true,
        data: { review: { ...review, status: 'approved' }, disclaimer: 'Approved' },
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    const { onUpdated } = renderActions('owner');

    fireEvent.click(screen.getByRole('button', { name: /^approve$/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    const approveButtons = screen.getAllByRole('button', { name: /^approve$/i });
    fireEvent.click(approveButtons[approveButtons.length - 1]!);
    await waitFor(() => expect(onUpdated).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalled();
  });

  it('requires rejection notes', async () => {
    renderActions('reviewer');
    fireEvent.click(screen.getByRole('button', { name: /reject review/i }));
    expect(await screen.findByText(/rejection notes are required/i)).toBeInTheDocument();
  });

  it('requires revision notes', async () => {
    renderActions('editor');
    fireEvent.click(screen.getByRole('button', { name: /request revision/i }));
    expect(await screen.findByText(/revision notes are required/i)).toBeInTheDocument();
  });

  it('hides approve for editors', () => {
    renderActions('editor');
    expect(screen.queryByRole('button', { name: /^approve$/i })).toBeNull();
    expect(screen.getByRole('button', { name: /request revision/i })).toBeInTheDocument();
  });

  it('prevents duplicate approve submissions while busy', async () => {
    let resolveFetch: ((value: unknown) => void) | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise((resolve) => {
            resolveFetch = resolve;
          }),
      ),
    );
    renderActions('owner');
    fireEvent.click(screen.getByRole('button', { name: /^approve$/i }));
    const confirmButtons = screen.getAllByRole('button', { name: /^approve$/i });
    fireEvent.click(confirmButtons[confirmButtons.length - 1]!);
    await waitFor(() => expect(screen.getByText(/working/i)).toBeInTheDocument());
    fireEvent.click(screen.getByText(/working/i));
    resolveFetch?.({
      ok: true,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({
        success: true,
        data: { review: { ...review, status: 'approved' }, disclaimer: 'Approved' },
      }),
    });
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1));
  });
});
