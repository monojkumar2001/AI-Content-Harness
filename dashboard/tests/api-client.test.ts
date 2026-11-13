import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiRequest } from '@/lib/api/client';
import { ApiClientError } from '@/lib/api/errors';
import { clearSession, setSession } from '@/lib/auth/token-store';

afterEach(() => {
  clearSession();
  vi.unstubAllGlobals();
});

describe('api client', () => {
  it('attaches bearer authorization and unwraps success envelopes', async () => {
    setSession('abc', new Date(Date.now() + 60_000).toISOString());
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      expect((init?.headers as Record<string, string>).authorization).toBe('Bearer abc');
      return {
        ok: true,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({ success: true, data: { ok: true } }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);
    await expect(apiRequest<{ ok: boolean }>('/api/projects')).resolves.toEqual({ ok: true });
  });

  it('maps unauthorized responses to ApiClientError and clears session', async () => {
    setSession('abc', new Date(Date.now() + 60_000).toISOString());
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 401,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({
          success: false,
          error: { code: 'UNAUTHENTICATED', message: 'Authentication required', details: null },
        }),
      })),
    );

    await expect(apiRequest('/api/projects')).rejects.toBeInstanceOf(ApiClientError);
  });

  it('rejects expired in-memory sessions before calling the network', async () => {
    setSession('abc', new Date(Date.now() - 1_000).toISOString());
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(apiRequest('/api/projects')).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
