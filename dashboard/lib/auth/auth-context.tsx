'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import * as authApi from '../api/auth';
import { isUnauthorized, userFacingMessage } from '../api/errors';
import type { User } from '../types';
import { clearSession, getAccessToken, setSession } from './token-store';

type AuthContextValue = {
  user: User | null;
  token: string | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (input: {
    email: string;
    password: string;
    displayName: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  handleAuthFailure: (error: unknown) => boolean;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(getAccessToken());
  const [ready] = useState(true);

  const applySession = useCallback((nextUser: User, nextToken: string, expiresAt: string) => {
    setSession(nextToken, expiresAt);
    setToken(nextToken);
    setUser(nextUser);
  }, []);

  const clear = useCallback(() => {
    clearSession();
    setToken(null);
    setUser(null);
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const session = await authApi.login({ email, password });
      applySession(session.user, session.token, session.expiresAt);
    },
    [applySession],
  );

  const register = useCallback(
    async (input: { email: string; password: string; displayName: string }) => {
      const session = await authApi.register(input);
      applySession(session.user, session.token, session.expiresAt);
    },
    [applySession],
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      clear();
    }
  }, [clear]);

  const handleAuthFailure = useCallback(
    (error: unknown) => {
      if (isUnauthorized(error)) {
        clear();
        return true;
      }
      return false;
    },
    [clear],
  );

  const value = useMemo(
    () => ({
      user,
      token,
      ready,
      login,
      register,
      logout,
      handleAuthFailure,
    }),
    [user, token, ready, login, register, logout, handleAuthFailure],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}

export function formatAuthError(error: unknown): string {
  return userFacingMessage(error);
}
