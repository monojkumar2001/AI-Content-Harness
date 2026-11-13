import { AppError } from '../../core/errors/AppError.js';
import { env } from '../../config/env.js';
import {
  createAuthSession,
  getAuthSessionByTokenHash,
  revokeAuthSession,
  touchAuthSession,
} from '../../database/repositories/auth-session.repository.js';
import {
  createUser,
  getUserById,
  getUserByNormalizedEmail,
  updateUserLastLogin,
} from '../../database/repositories/user.repository.js';
import {
  createProjectMember,
  getProjectMember,
} from '../../database/repositories/project-member.repository.js';
import {
  listUnownedProjects,
  setProjectOwner,
} from '../../database/repositories/project.repository.js';
import { withTransaction } from '../../database/connection.js';
import { assertLoginRateLimit, assertRegisterRateLimit } from './auth.rate-limit.js';
import { loginSchema, normalizeEmail, registerSchema } from './auth.schemas.js';
import { hashPassword, verifyPassword } from './password.js';
import { generateSessionToken, hashIpForStorage, hashSessionToken } from './token.js';
import type { AuthUserView } from './auth.types.js';

function serializeUser(user: {
  id: string;
  email: string;
  display_name: string;
  status: 'active' | 'disabled';
  created_at: string;
  last_login_at: string | null;
}): AuthUserView {
  return {
    id: user.id,
    email: user.email,
    displayName: user.display_name,
    status: user.status,
    createdAt: user.created_at,
    lastLoginAt: user.last_login_at,
  };
}

function sessionExpiryIso(): string {
  return new Date(Date.now() + env.AUTH_SESSION_TTL_SECONDS * 1000).toISOString();
}

let dummyPasswordHashPromise: Promise<string> | null = null;
function getDummyPasswordHash(): Promise<string> {
  if (!dummyPasswordHashPromise) {
    dummyPasswordHashPromise = hashPassword('__invalid-login-dummy__');
  }
  return dummyPasswordHashPromise;
}

export class AuthService {
  async register(
    raw: unknown,
    meta?: { ip?: string; userAgent?: string; rateKey?: string },
  ) {
    assertRegisterRateLimit(meta?.rateKey ?? meta?.ip ?? 'register');
    const input = registerSchema.parse(raw);
    const emailNormalized = normalizeEmail(input.email);

    if (getUserByNormalizedEmail(emailNormalized)) {
      throw new AppError(409, 'Email is already registered', { code: 'EMAIL_TAKEN' });
    }

    const passwordHash = await hashPassword(input.password);
    const user = createUser({
      email: input.email.trim(),
      emailNormalized,
      passwordHash,
      displayName: input.displayName,
    });

    const token = generateSessionToken();
    const session = createAuthSession({
      userId: user.id,
      tokenHash: hashSessionToken(token),
      expiresAt: sessionExpiryIso(),
      userAgent: meta?.userAgent ?? null,
      ipHash: hashIpForStorage(meta?.ip),
    });
    updateUserLastLogin(user.id);

    return {
      user: serializeUser(user),
      token,
      expiresAt: session.expires_at,
      tokenType: 'Bearer' as const,
    };
  }

  async login(
    raw: unknown,
    meta?: { ip?: string; userAgent?: string; rateKey?: string },
  ) {
    assertLoginRateLimit(meta?.rateKey ?? meta?.ip ?? 'login');
    const input = loginSchema.parse(raw);
    const emailNormalized = normalizeEmail(input.email);
    const user = getUserByNormalizedEmail(emailNormalized);

    // Constant-ish failure path: always verify against a dummy when missing.
    const hash = user?.password_hash ?? (await getDummyPasswordHash());
    const ok = await verifyPassword(input.password, hash);

    if (!user || !ok) {
      throw new AppError(401, 'Invalid email or password', { code: 'INVALID_CREDENTIALS' });
    }
    if (user.status !== 'active') {
      throw new AppError(403, 'Account is disabled', { code: 'ACCOUNT_DISABLED' });
    }

    const token = generateSessionToken();
    const session = createAuthSession({
      userId: user.id,
      tokenHash: hashSessionToken(token),
      expiresAt: sessionExpiryIso(),
      userAgent: meta?.userAgent ?? null,
      ipHash: hashIpForStorage(meta?.ip),
    });
    updateUserLastLogin(user.id);

    return {
      user: serializeUser(user),
      token,
      expiresAt: session.expires_at,
      tokenType: 'Bearer' as const,
    };
  }

  logout(token: string | null | undefined): { revoked: boolean } {
    if (!token) {
      return { revoked: false };
    }
    const session = getAuthSessionByTokenHash(hashSessionToken(token));
    if (!session || session.revoked_at) {
      return { revoked: false };
    }
    return { revoked: revokeAuthSession(session.id) };
  }

  resolveSession(token: string): {
    userId: string;
    email: string;
    displayName: string;
    sessionId: string;
  } {
    const session = getAuthSessionByTokenHash(hashSessionToken(token));
    if (!session || session.revoked_at) {
      throw new AppError(401, 'Authentication required', { code: 'UNAUTHENTICATED' });
    }
    if (new Date(session.expires_at).getTime() <= Date.now()) {
      revokeAuthSession(session.id);
      throw new AppError(401, 'Session expired', { code: 'SESSION_EXPIRED' });
    }
    const user = getUserById(session.user_id);
    if (!user || user.status !== 'active') {
      revokeAuthSession(session.id);
      throw new AppError(401, 'Authentication required', { code: 'UNAUTHENTICATED' });
    }
    touchAuthSession(session.id);
    return {
      userId: user.id,
      email: user.email,
      displayName: user.display_name,
      sessionId: session.id,
    };
  }

  me(userId: string): AuthUserView {
    const user = getUserById(userId);
    if (!user) {
      throw new AppError(401, 'Authentication required', { code: 'UNAUTHENTICATED' });
    }
    return serializeUser(user);
  }

  /**
   * Explicit one-time-style claim for unowned legacy projects.
   * Disabled unless AUTH_ALLOW_LEGACY_CLAIM=true (blocked in production by env schema).
   */
  claimLegacyProjects(userId: string) {
    if (!env.AUTH_ALLOW_LEGACY_CLAIM) {
      throw new AppError(403, 'Legacy project claim is disabled', {
        code: 'LEGACY_CLAIM_DISABLED',
      });
    }
    const user = getUserById(userId);
    if (!user || user.status !== 'active') {
      throw new AppError(401, 'Authentication required', { code: 'UNAUTHENTICATED' });
    }

    return withTransaction(() => {
      const unowned = listUnownedProjects();
      const claimed: string[] = [];
      for (const project of unowned) {
        setProjectOwner(project.id, userId);
        if (!getProjectMember(project.id, userId)) {
          createProjectMember({
            projectId: project.id,
            userId,
            role: 'owner',
          });
        }
        claimed.push(project.id);
      }
      return { claimedCount: claimed.length, projectIds: claimed };
    });
  }
}

export const authService = new AuthService();

export function extractBearerToken(authorizationHeader: string | undefined): string | null {
  if (!authorizationHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authorizationHeader.trim());
  if (!match?.[1]) return null;
  const token = match[1].trim();
  if (!token || token.includes(' ')) return null;
  return token;
}
