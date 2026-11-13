/**
 * In-memory Bearer token store.
 * Tokens are never written to localStorage, sessionStorage, cookies, or URLs.
 * A full page reload clears the token and requires login again (MVP limitation).
 */

let accessToken: string | null = null;
let expiresAt: string | null = null;

export function getAccessToken(): string | null {
  return accessToken;
}

export function getTokenExpiresAt(): string | null {
  return expiresAt;
}

export function setSession(token: string, tokenExpiresAt: string): void {
  accessToken = token;
  expiresAt = tokenExpiresAt;
}

export function clearSession(): void {
  accessToken = null;
  expiresAt = null;
}

export function isSessionExpired(now = Date.now()): boolean {
  if (!accessToken || !expiresAt) {
    return true;
  }
  const expiry = Date.parse(expiresAt);
  if (Number.isNaN(expiry)) {
    return true;
  }
  return expiry <= now;
}
