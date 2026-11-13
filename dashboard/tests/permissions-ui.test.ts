import { describe, expect, it } from 'vitest';
import { roleHasPermission } from '@/lib/permissions';

describe('permission-aware controls', () => {
  it('allows owners to manage members and decide reviews', () => {
    expect(roleHasPermission('owner', 'project.members')).toBe(true);
    expect(roleHasPermission('owner', 'reviews.decide')).toBe(true);
  });

  it('blocks editors from approve decisions', () => {
    expect(roleHasPermission('editor', 'reviews.decide')).toBe(false);
    expect(roleHasPermission('editor', 'reviews.request_revision')).toBe(true);
    expect(roleHasPermission('editor', 'jobs.manage')).toBe(true);
  });

  it('allows reviewers to decide but not manage jobs', () => {
    expect(roleHasPermission('reviewer', 'reviews.decide')).toBe(true);
    expect(roleHasPermission('reviewer', 'jobs.manage')).toBe(false);
    expect(roleHasPermission('reviewer', 'project.manage')).toBe(false);
  });
});
