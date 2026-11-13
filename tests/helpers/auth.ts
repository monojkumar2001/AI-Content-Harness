import { createProjectMember, getProjectMember } from '../../src/database/repositories/project-member.repository.js';
import { setProjectOwner } from '../../src/database/repositories/project.repository.js';
import { authService } from '../../src/modules/auth/auth.service.js';
import { resetAuthRateLimitForTests } from '../../src/modules/auth/auth.rate-limit.js';

export function authHeader(token: string): { authorization: string } {
  return { authorization: `Bearer ${token}` };
}

export async function registerTestUser(options?: {
  email?: string;
  password?: string;
  displayName?: string;
}) {
  resetAuthRateLimitForTests();
  const email = options?.email ?? `user-${Date.now()}-${Math.random().toString(16).slice(2)}@example.com`;
  const password = options?.password ?? 'Password1ab';
  const result = await authService.register({
    email,
    password,
    displayName: options?.displayName ?? 'Test User',
  });
  return {
    userId: result.user.id,
    email: result.user.email,
    password,
    token: result.token,
    headers: authHeader(result.token),
  };
}

/** Attach ownership for projects created via repositories in tests. */
export function grantProjectOwner(projectId: string, userId: string): void {
  setProjectOwner(projectId, userId);
  if (!getProjectMember(projectId, userId)) {
    createProjectMember({ projectId, userId, role: 'owner' });
  }
}

export async function fetchAuthed(
  baseUrl: string,
  path: string,
  token: string,
  init?: RequestInit,
): Promise<Response> {
  const headers = new Headers(init?.headers);
  headers.set('authorization', `Bearer ${token}`);
  if (init?.body && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  return fetch(`${baseUrl}${path}`, { ...init, headers });
}
