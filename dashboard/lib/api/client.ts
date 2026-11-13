import { clearSession, getAccessToken, isSessionExpired } from '../auth/token-store';
import type { ApiErrorBody, ApiSuccess } from '../types';
import { ApiClientError } from './errors';

const API_BASE = (process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:3000').replace(
  /\/$/,
  '',
);

type RequestOptions = {
  method?: string;
  body?: unknown;
  token?: string | null;
  auth?: boolean;
  signal?: AbortSignal;
};

export function getApiBaseUrl(): string {
  return API_BASE;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, signal } = options;
  const requireAuth = options.auth !== false;
  const headers: Record<string, string> = {};

  if (body !== undefined) {
    headers['content-type'] = 'application/json';
  }

  if (requireAuth) {
    if (isSessionExpired()) {
      clearSession();
      throw new ApiClientError(401, 'UNAUTHENTICATED', 'Authentication required');
    }
    const token = options.token ?? getAccessToken();
    if (!token) {
      throw new ApiClientError(401, 'UNAUTHENTICATED', 'Authentication required');
    }
    headers.authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
      signal,
    });
  } catch (error) {
    if (error instanceof ApiClientError) {
      throw error;
    }
    throw new TypeError('Network request failed');
  }

  const contentType = response.headers.get('content-type') ?? '';
  const isJson = contentType.includes('application/json');
  const payload = isJson ? ((await response.json()) as ApiSuccess<T> | ApiErrorBody) : null;

  if (!response.ok) {
    if (response.status === 401) {
      clearSession();
    }
    const errorBody = payload && 'success' in payload && payload.success === false ? payload.error : null;
    throw new ApiClientError(
      response.status,
      errorBody?.code ?? 'HTTP_ERROR',
      errorBody?.message ?? `Request failed (${response.status})`,
      errorBody?.details ?? null,
    );
  }

  if (!payload || !('success' in payload) || payload.success !== true) {
    throw new ApiClientError(500, 'INVALID_RESPONSE', 'Unexpected API response shape');
  }

  return payload.data;
}

export async function apiRequestBlob(path: string, signal?: AbortSignal): Promise<Blob> {
  if (isSessionExpired()) {
    clearSession();
    throw new ApiClientError(401, 'UNAUTHENTICATED', 'Authentication required');
  }
  const token = getAccessToken();
  if (!token) {
    throw new ApiClientError(401, 'UNAUTHENTICATED', 'Authentication required');
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: 'GET',
      headers: { authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal,
    });
  } catch {
    throw new TypeError('Network request failed');
  }

  if (!response.ok) {
    if (response.status === 401) {
      clearSession();
    }
    throw new ApiClientError(response.status, 'HTTP_ERROR', `Failed to load media (${response.status})`);
  }

  return response.blob();
}
