'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth/auth-context';
import { Button } from '../ui/Button';

const NAV = [
  { href: '/dashboard', label: 'Dashboard' },
  { href: '/projects', label: 'Projects' },
  { href: '/jobs', label: 'Jobs' },
  { href: '/reviews', label: 'Review Center' },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);

  async function onLogout() {
    await logout();
    router.replace('/login');
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div>
          <div className="brand-mark">Content Harness</div>
          <div className="brand-sub">Editorial operations</div>
        </div>
        <nav className="nav-list" aria-label="Primary">
          {NAV.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`nav-link ${active ? 'active' : ''}`}
                onClick={() => setOpen(false)}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div style={{ marginTop: 'auto' }}>
          <p className="muted" style={{ fontSize: '0.8rem', marginBottom: '0.5rem' }}>
            Session is memory-only. Reloading requires sign-in.
          </p>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <Button
              variant="secondary"
              className="mobile-nav-toggle"
              aria-label="Open navigation"
              onClick={() => setOpen((value) => !value)}
            >
              Menu
            </Button>
            <div>
              <strong>{user?.displayName ?? 'Operator'}</strong>
              <div className="muted" style={{ fontSize: '0.8rem' }}>
                {user?.email}
              </div>
            </div>
          </div>
          <Button variant="secondary" onClick={() => void onLogout()}>
            Log out
          </Button>
        </header>
        <div className="page">{children}</div>
      </div>

      {open ? (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={() => setOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.45)',
            border: 0,
            zIndex: 30,
          }}
        />
      ) : null}
    </div>
  );
}
