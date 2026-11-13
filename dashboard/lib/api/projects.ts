import type { Platform, PipelineType, Project, ProjectMember, ProjectStatus } from '../types';
import { apiRequest } from './client';

export function listProjects(): Promise<Project[]> {
  return apiRequest<Project[]>('/api/projects');
}

export function getProject(id: string): Promise<Project> {
  return apiRequest<Project>(`/api/projects/${id}`);
}

export function createProject(input: {
  name: string;
  description?: string | null;
  pipelineType: PipelineType;
  platform: Platform;
  settings?: Record<string, unknown>;
  status?: ProjectStatus;
}): Promise<Project> {
  return apiRequest<Project>('/api/projects', { method: 'POST', body: input });
}

export function updateProject(
  id: string,
  input: Partial<{
    name: string;
    description: string | null;
    pipelineType: PipelineType;
    platform: Platform;
    settings: Record<string, unknown>;
    status: ProjectStatus;
  }>,
): Promise<Project> {
  return apiRequest<Project>(`/api/projects/${id}`, { method: 'PATCH', body: input });
}

export function deleteProject(id: string): Promise<null> {
  return apiRequest<null>(`/api/projects/${id}`, { method: 'DELETE' });
}

export function listMembers(projectId: string): Promise<ProjectMember[]> {
  return apiRequest<ProjectMember[]>(`/api/projects/${projectId}/members`);
}

export function addMember(
  projectId: string,
  input: { email: string; role: 'editor' | 'reviewer' },
): Promise<ProjectMember> {
  return apiRequest<ProjectMember>(`/api/projects/${projectId}/members`, {
    method: 'POST',
    body: input,
  });
}

export function updateMemberRole(
  projectId: string,
  userId: string,
  role: 'editor' | 'reviewer',
): Promise<ProjectMember> {
  return apiRequest<ProjectMember>(`/api/projects/${projectId}/members/${userId}`, {
    method: 'PATCH',
    body: { role },
  });
}

export function removeMember(projectId: string, userId: string): Promise<null> {
  return apiRequest<null>(`/api/projects/${projectId}/members/${userId}`, {
    method: 'DELETE',
  });
}
