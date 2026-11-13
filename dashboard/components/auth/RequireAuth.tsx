'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth/auth-context';
import { Spinner } from '../ui/Spinner';

export function RequireAuth({ children }: { children: ReactNode }) {
  const { token, ready } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!ready) return;
    if (!token) {
      const next = encodeURIComponent(pathname || '/dashboard');
      router.replace(`/login?next=${next}&reason=session`);
    }
  }, [ready, token, router, pathname]);

  if (!ready) {
    return <Spinner label="Checking session…" />;
  }

  if (!token) {
    return <Spinner label="Redirecting to sign in…" />;
  }

  return <>{children}</>;
}
