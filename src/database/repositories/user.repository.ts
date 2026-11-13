import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from '../connection.js';
import type { UserRow, UserStatus } from '../types.js';

function nowIso(): string {
  return new Date().toISOString();
}

export interface CreateUserInput {
  email: string;
  emailNormalized: string;
  passwordHash: string;
  displayName: string;
  status?: UserStatus;
}

export function createUser(input: CreateUserInput): UserRow {
  const id = uuidv4();
  const ts = nowIso();
  getDatabase()
    .prepare(
      `INSERT INTO users
        (id, email, email_normalized, password_hash, display_name, status, created_at, updated_at, last_login_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    )
    .run(
      id,
      input.email,
      input.emailNormalized,
      input.passwordHash,
      input.displayName,
      input.status ?? 'active',
      ts,
      ts,
    );
  const user = getUserById(id);
  if (!user) throw new Error('Failed to create user');
  return user;
}

export function getUserById(id: string): UserRow | null {
  const row = getDatabase()
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(id) as unknown as UserRow | undefined;
  return row ?? null;
}

export function getUserByNormalizedEmail(emailNormalized: string): UserRow | null {
  const row = getDatabase()
    .prepare('SELECT * FROM users WHERE email_normalized = ?')
    .get(emailNormalized) as unknown as UserRow | undefined;
  return row ?? null;
}

export function updateUserLastLogin(id: string): void {
  getDatabase()
    .prepare(`UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?`)
    .run(nowIso(), nowIso(), id);
}

export function setUserStatus(id: string, status: UserStatus): UserRow | null {
  getDatabase()
    .prepare(`UPDATE users SET status = ?, updated_at = ? WHERE id = ?`)
    .run(status, nowIso(), id);
  return getUserById(id);
}
