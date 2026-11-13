import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from '../connection.js';
import type { AuthSessionRow } from '../types.js';

function nowIso(): string {
  return new Date().toISOString();
}

export interface CreateAuthSessionInput {
  userId: string;
  tokenHash: string;
  expiresAt: string;
  userAgent?: string | null;
  ipHash?: string | null;
}

export function createAuthSession(input: CreateAuthSessionInput): AuthSessionRow {
  const id = uuidv4();
  const ts = nowIso();
  getDatabase()
    .prepare(
      `INSERT INTO auth_sessions
        (id, user_id, token_hash, expires_at, revoked_at, created_at, last_seen_at, user_agent, ip_hash)
       VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.userId,
      input.tokenHash,
      input.expiresAt,
      ts,
      ts,
      input.userAgent ?? null,
      input.ipHash ?? null,
    );
  const row = getAuthSessionById(id);
  if (!row) throw new Error('Failed to create auth session');
  return row;
}

export function getAuthSessionById(id: string): AuthSessionRow | null {
  const row = getDatabase()
    .prepare('SELECT * FROM auth_sessions WHERE id = ?')
    .get(id) as unknown as AuthSessionRow | undefined;
  return row ?? null;
}

export function getAuthSessionByTokenHash(tokenHash: string): AuthSessionRow | null {
  const row = getDatabase()
    .prepare('SELECT * FROM auth_sessions WHERE token_hash = ?')
    .get(tokenHash) as unknown as AuthSessionRow | undefined;
  return row ?? null;
}

export function touchAuthSession(id: string): void {
  getDatabase()
    .prepare(`UPDATE auth_sessions SET last_seen_at = ? WHERE id = ? AND revoked_at IS NULL`)
    .run(nowIso(), id);
}

export function revokeAuthSession(id: string): boolean {
  const result = getDatabase()
    .prepare(
      `UPDATE auth_sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL`,
    )
    .run(nowIso(), id);
  return Number(result.changes) > 0;
}

export function revokeAllSessionsForUser(userId: string): number {
  const result = getDatabase()
    .prepare(
      `UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`,
    )
    .run(nowIso(), userId);
  return Number(result.changes);
}
