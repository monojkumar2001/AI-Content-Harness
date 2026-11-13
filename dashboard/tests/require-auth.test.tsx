import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RequireAuth } from '@/components/auth/RequireAuth';
import { AuthProvider } from '@/lib/auth/auth-context';
import { clearSession } from '@/lib/auth/token-store';

const replace = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  usePathname: () => '/dashboard',
}));

afterEach(() => {
  cleanup();
  clearSession();
  replace.mockReset();
});

describe('route protection', () => {
  it('redirects unauthenticated users to login', async () => {
    render(
      <AuthProvider>
        <RequireAuth>
          <div>Secret</div>
        </RequireAuth>
      </AuthProvider>,
    );
    expect(await screen.findByText(/redirecting to sign in/i)).toBeInTheDocument();
    expect(replace).toHaveBeenCalledWith(expect.stringContaining('/login?'));
  });
});
