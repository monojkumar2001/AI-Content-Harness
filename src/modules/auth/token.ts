import { createHash, randomBytes } from 'node:crypto';

/** Opaque bearer token — never stored plaintext; only SHA-256 hash is persisted. */
export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function hashIpForStorage(ip: string | undefined): string | null {
  if (!ip) return null;
  return createHash('sha256').update(ip, 'utf8').digest('hex');
}
