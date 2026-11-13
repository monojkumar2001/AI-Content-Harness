import { getAccessToken, isSessionExpired, clearSession } from '../auth/token-store';
import type { Asset } from '../types';
import { apiRequest, getApiBaseUrl } from './client';
import { ApiClientError } from './errors';

export function listProjectCharacters(projectId: string): Promise<Asset[]> {
  return apiRequest<Asset[]>(`/api/projects/${projectId}/characters`);
}

export async function uploadProjectCharacter(projectId: string, file: File): Promise<Asset> {
  if (isSessionExpired()) {
    clearSession();
    throw new ApiClientError(401, 'UNAUTHENTICATED', 'Authentication required');
  }
  const token = getAccessToken();
  if (!token) {
    throw new ApiClientError(401, 'UNAUTHENTICATED', 'Authentication required');
  }
  const form = new FormData();
  form.append('projectId', projectId);
  form.append('image', file);
  const response = await fetch(`${getApiBaseUrl()}/api/characters/upload`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
    body: form,
    cache: 'no-store',
  });
  const payload = (await response.json()) as
    | { success: true; data: Asset }
    | { success: false; error: { code: string; message: string; details: unknown } };
  if (!response.ok || !('success' in payload) || payload.success !== true) {
    const errorBody = 'success' in payload && payload.success === false ? payload.error : null;
    throw new ApiClientError(
      response.status,
      errorBody?.code ?? 'HTTP_ERROR',
      errorBody?.message ?? 'Upload failed',
      errorBody?.details ?? null,
    );
  }
  return payload.data;
}
