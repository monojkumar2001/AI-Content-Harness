import type { ProjectRole } from './types';

export type UiPermission =
  | 'project.manage'
  | 'project.members'
  | 'jobs.manage'
  | 'assets.read'
  | 'reviews.read'
  | 'reviews.decide'
  | 'reviews.request_revision';

const ROLE_PERMISSIONS: Record<ProjectRole, ReadonlySet<UiPermission>> = {
  owner: new Set([
    'project.manage',
    'project.members',
    'jobs.manage',
    'assets.read',
    'reviews.read',
    'reviews.decide',
    'reviews.request_revision',
  ]),
  editor: new Set([
    'jobs.manage',
    'assets.read',
    'reviews.read',
    'reviews.request_revision',
  ]),
  reviewer: new Set([
    'assets.read',
    'reviews.read',
    'reviews.decide',
    'reviews.request_revision',
  ]),
};

export function roleHasPermission(role: ProjectRole | undefined, permission: UiPermission): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role].has(permission);
}
