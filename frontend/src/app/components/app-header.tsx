'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import styles from './app-header.module.css';
import {
  SessionUser,
  clearSession,
  fetchCurrentUser,
  installSessionExpiryHandler,
  landingPathFor,
  loginPathFor,
  tokenClaims,
  useIsClient,
  useStoredToken,
} from '../lib/session';

// Install before any page runs its first request (child effects run before this component's).
installSessionExpiryHandler();

interface NavItem {
  href: string;
  label: string;
  show: (user: SessionUser) => boolean;
}

const isTenantUser = (user: SessionUser) => user.scope === 'TENANT_USER';
const isPlatformAdmin = (user: SessionUser) => user.scope === 'PLATFORM_ADMIN';

const NAV_ITEMS: NavItem[] = [
  { href: '/', label: 'Home', show: () => true },
  { href: '/platform-admin', label: 'Tenants', show: isPlatformAdmin },
  { href: '/workspace', label: 'My work', show: isTenantUser },
  { href: '/documents', label: 'Documents', show: () => true },
  { href: '/documents/approvals', label: 'Approvals', show: isTenantUser },
  { href: '/documents/change-requests', label: 'Change requests', show: () => true },
  { href: '/documents/periodic-reviews', label: 'Periodic reviews', show: () => true },
  { href: '/forms', label: 'Forms', show: isTenantUser },
  { href: '/tenant-admin', label: 'Members', show: (user) => isTenantUser(user) && user.isTenantAdmin },
  { href: '/audit-logs', label: 'Audit log', show: () => true },
];

/** The nav item for the current page: the longest link that matches the path. */
function activeHref(pathname: string, items: NavItem[]) {
  return items
    .filter((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
}

export function AppHeader() {
  const pathname = usePathname();
  const isClient = useIsClient();
  const token = useStoredToken();
  const claims = useMemo(() => tokenClaims(token), [token]);
  const [profile, setProfile] = useState<{ token: string; user: SessionUser } | null>(null);

  // Navigation shows straight away from the token's claims, then the server profile
  // (name, designation, tenant, current admin rights) replaces them.
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    fetchCurrentUser()
      .then((user) => { if (!cancelled && user) setProfile({ token, user }); })
      .catch(() => { /* Backend unreachable: keep the token-based navigation. */ });
    return () => { cancelled = true; };
  }, [token]);

  const user = profile && profile.token === token ? profile.user : claims;

  if (pathname.startsWith('/login')) return null;

  function signOut() {
    const scope = user?.scope;
    clearSession();
    window.location.assign(loginPathFor(scope));
  }

  const items = user ? NAV_ITEMS.filter((item) => item.show(user)) : [];
  const current = activeHref(pathname, items);

  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <Link className={styles.brand} href={user ? landingPathFor(user) : '/'}>
          <span className={styles.mark}>ERP</span>
          <span className={styles.brandText}>
            <strong>Quality ERP</strong>
            <small>{user?.scope === 'PLATFORM_ADMIN' ? 'Platform administration' : user?.tenant?.name ?? 'Document control'}</small>
          </span>
        </Link>

        {items.length > 0 && (
          <nav className={styles.nav} aria-label="Main">
            {items.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`${styles.link} ${item.href === current ? styles.active : ''}`}
                aria-current={item.href === current ? 'page' : undefined}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        )}

        <div className={styles.account}>
          {user ? (
            <>
              <span className={styles.identity}>
                <strong>{user.name ?? user.email}</strong>
                <small>{user.scope === 'PLATFORM_ADMIN' ? 'Platform Admin' : user.isTenantAdmin ? 'Tenant Admin' : user.designation ?? user.email}</small>
              </span>
              <button type="button" className={styles.signOut} onClick={signOut}>Sign out</button>
            </>
          ) : isClient ? (
            <Link className={styles.signIn} href="/login">Sign in</Link>
          ) : null}
        </div>
      </div>
    </header>
  );
}
