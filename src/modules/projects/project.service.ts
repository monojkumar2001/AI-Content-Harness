import { AppError } from '../../core/errors/AppError.js';
import { withTransaction } from '../../database/connection.js';
import {
  createProject,
  deleteProject,
  getProjectById,
  listProjectsForUser,
  updateProject,
  type CreateProjectInput,
  type UpdateProjectInput,
} from '../../database/repositories/project.repository.js';
import {
  createProjectMember,
  deleteProjectMember,
  getProjectMember,
  listProjectMembers,
  updateProjectMemberRole,
} from '../../database/repositories/project-member.repository.js';
import { getUserByNormalizedEmail } from '../../database/repositories/user.repository.js';
import type { ProjectMemberRole, ProjectRow } from '../../database/types.js';
import { parseJson } from '../../utils/json.js';
import { assertUuid } from '../../utils/ids.js';
import {
  assertProjectPermission,
  getMembershipOrThrow,
} from '../auth/authorization.service.js';
import { addMemberSchema, normalizeEmail, updateMemberRoleSchema } from '../auth/auth.schemas.js';

export function serializeProject(row: ProjectRow, role?: ProjectMemberRole | null) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    pipelineType: row.pipeline_type,
    platform: row.platform,
    settings: parseJson<Record<string, unknown>>(row.settings, {}),
    status: row.status,
    ownerUserId: row.owner_user_id,
    ...(role ? { membershipRole: role } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class ProjectService {
  create(input: CreateProjectInput & { ownerUserId: string }) {
    if (!input.ownerUserId) {
      throw new AppError(401, 'Authentication required', { code: 'UNAUTHENTICATED' });
    }
    return withTransaction(() => {
      const project = createProject({
        ...input,
        ownerUserId: input.ownerUserId,
      });
      createProjectMember({
        projectId: project.id,
        userId: input.ownerUserId,
        role: 'owner',
      });
      return serializeProject(project, 'owner');
    });
  }

  listForUser(userId: string) {
    return listProjectsForUser(userId).map((row) => {
      const member = getProjectMember(row.id, userId);
      return serializeProject(row, member?.role ?? null);
    });
  }

  getByIdForUser(id: string, userId: string) {
    assertUuid(id, 'projectId');
    const { role } = getMembershipOrThrow(id, userId);
    const project = getProjectById(id)!;
    return serializeProject(project, role);
  }

  updateForUser(id: string, userId: string, input: UpdateProjectInput) {
    assertProjectPermission(id, userId, 'project.manage');
    const updated = updateProject(id, input);
    if (!updated) {
      throw new AppError(404, 'Project not found', { code: 'PROJECT_NOT_FOUND' });
    }
    return serializeProject(updated, 'owner');
  }

  deleteForUser(id: string, userId: string) {
    assertProjectPermission(id, userId, 'project.manage');
    const deleted = deleteProject(id);
    if (!deleted) {
      throw new AppError(404, 'Project not found', { code: 'PROJECT_NOT_FOUND' });
    }
  }

  listMembers(projectId: string, userId: string) {
    assertProjectPermission(projectId, userId, 'project.members');
    return listProjectMembers(projectId).map((m) => ({
      userId: m.user_id,
      role: m.role,
      createdAt: m.created_at,
      updatedAt: m.updated_at,
    }));
  }

  addMember(projectId: string, actorUserId: string, raw: unknown) {
    assertProjectPermission(projectId, actorUserId, 'project.members');
    const body = addMemberSchema.parse(raw);
    const invitee = getUserByNormalizedEmail(normalizeEmail(body.email));
    if (!invitee) {
      throw new AppError(404, 'User not found', { code: 'USER_NOT_FOUND' });
    }
    if (invitee.id === actorUserId) {
      throw new AppError(400, 'Cannot change own membership this way', {
        code: 'INVALID_MEMBERSHIP',
      });
    }
    const existing = getProjectMember(projectId, invitee.id);
    if (existing) {
      throw new AppError(409, 'User is already a project member', {
        code: 'MEMBER_EXISTS',
      });
    }
    const member = createProjectMember({
      projectId,
      userId: invitee.id,
      role: body.role,
    });
    return {
      userId: member.user_id,
      email: invitee.email,
      role: member.role,
      createdAt: member.created_at,
    };
  }

  updateMember(projectId: string, actorUserId: string, memberUserId: string, raw: unknown) {
    assertProjectPermission(projectId, actorUserId, 'project.members');
    assertUuid(memberUserId, 'userId');
    const body = updateMemberRoleSchema.parse(raw);
    const project = getProjectById(projectId);
    if (project?.owner_user_id === memberUserId) {
      throw new AppError(400, 'Cannot change the project owner role', {
        code: 'INVALID_MEMBERSHIP',
      });
    }
    const updated = updateProjectMemberRole(projectId, memberUserId, body.role);
    if (!updated) {
      throw new AppError(404, 'Member not found', { code: 'MEMBER_NOT_FOUND' });
    }
    return {
      userId: updated.user_id,
      role: updated.role,
      updatedAt: updated.updated_at,
    };
  }

  removeMember(projectId: string, actorUserId: string, memberUserId: string) {
    assertProjectPermission(projectId, actorUserId, 'project.members');
    assertUuid(memberUserId, 'userId');
    const project = getProjectById(projectId);
    if (project?.owner_user_id === memberUserId) {
      throw new AppError(400, 'Cannot remove the project owner', {
        code: 'INVALID_MEMBERSHIP',
      });
    }
    if (!deleteProjectMember(projectId, memberUserId)) {
      throw new AppError(404, 'Member not found', { code: 'MEMBER_NOT_FOUND' });
    }
  }
}

export const projectService = new ProjectService();
