import type { AuthSession, User } from '../types';
import { apiRequest } from './client';

export function register(input: {
  email: string;
  password: string;
  displayName: string;
}): Promise<AuthSession> {
  return apiRequest<AuthSession>('/api/auth/register', {
    method: 'POST',
    body: input,
    auth: false,
  });
}

export function login(input: { email: string; password: string }): Promise<AuthSession> {
  return apiRequest<AuthSession>('/api/auth/login', {
    method: 'POST',
    body: input,
    auth: false,
  });
}

export function logout(): Promise<{ revoked: boolean }> {
  return apiRequest<{ revoked: boolean }>('/api/auth/logout', {
    method: 'POST',
    auth: true,
  }).catch(async (error) => {
    // Logout is best-effort; clear local session even if server call fails.
    if (error instanceof TypeError) {
      return { revoked: false };
    }
    return { revoked: false };
  });
}

export function fetchMe(): Promise<User> {
  return apiRequest<User>('/api/auth/me');
}
