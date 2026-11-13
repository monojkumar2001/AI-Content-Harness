import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginForm } from '@/components/auth/LoginForm';
import { RegisterForm } from '@/components/auth/RegisterForm';
import { AuthProvider } from '@/lib/auth/auth-context';
import { clearSession } from '@/lib/auth/token-store';

const replace = vi.fn();
const push = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push }),
  useSearchParams: () => new URLSearchParams('reason=session'),
  usePathname: () => '/login',
}));

function wrap(ui: ReactElement) {
  return render(<AuthProvider>{ui}</AuthProvider>);
}

afterEach(() => {
  cleanup();
  clearSession();
  vi.unstubAllGlobals();
  replace.mockReset();
  push.mockReset();
});

beforeEach(() => {
  clearSession();
});

describe('auth forms', () => {
  it('validates login fields', async () => {
    wrap(<LoginForm />);
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByText(/valid email/i)).toBeInTheDocument();
    expect(screen.getByText(/password is required/i)).toBeInTheDocument();
  });

  it('validates registration fields', async () => {
    wrap(<RegisterForm />);
    fireEvent.click(screen.getByRole('button', { name: /create account/i }));
    expect(await screen.findByText(/display name is required/i)).toBeInTheDocument();
    expect(screen.getByText(/valid email/i)).toBeInTheDocument();
  });

  it('rejects weak registration passwords', async () => {
    wrap(<RegisterForm />);
    fireEvent.change(screen.getByLabelText(/display name/i), { target: { value: 'Ada' } });
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'ada@example.com' } });
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'short' } });
    fireEvent.click(screen.getByRole('button', { name: /create account/i }));
    expect(await screen.findByText(/at least 10 characters/i)).toBeInTheDocument();
  });

  it('logs in successfully and stores an in-memory token', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({
          success: true,
          data: {
            user: {
              id: 'u1',
              email: 'ada@example.com',
              displayName: 'Ada',
              status: 'active',
              createdAt: new Date().toISOString(),
              lastLoginAt: null,
            },
            token: 'test-token',
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
            tokenType: 'Bearer',
          },
        }),
      })),
    );

    wrap(<LoginForm />);
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'ada@example.com' } });
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'Password1ab' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(window.localStorage.getItem('token')).toBeNull();
  });

  it('shows failed login errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 401,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({
          success: false,
          error: { code: 'UNAUTHENTICATED', message: 'Invalid credentials', details: null },
        }),
      })),
    );

    wrap(<LoginForm />);
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'ada@example.com' } });
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'Password1ab' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByText(/session has expired|invalid credentials|sign in again/i)).toBeInTheDocument();
  });
});
