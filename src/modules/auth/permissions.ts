import type { ProjectMemberRole } from '../../database/types.js';

export type ProjectPermission =
  | 'project.manage'
  | 'project.members'
  | 'jobs.manage'
  | 'assets.read'
  | 'reviews.read'
  | 'reviews.decide'
  | 'reviews.request_revision';

const ROLE_PERMISSIONS: Record<ProjectMemberRole, ReadonlySet<ProjectPermission>> = {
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

export function roleHasPermission(
  role: ProjectMemberRole,
  permission: ProjectPermission,
): boolean {
  return ROLE_PERMISSIONS[role].has(permission);
}
