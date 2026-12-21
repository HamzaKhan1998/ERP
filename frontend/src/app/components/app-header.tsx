'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import styles from './app-header.module.css';
import {
  CHANGE_PASSWORD_PATH,
  SessionUser,
  clearSession,
  installSessionExpiryHandler,
  landingPathFor,
  loginPathFor,
  roleLabel,
  useCurrentUser,
  useIsClient,
  canViewAuditLog,
} from '../lib/session';

// Install before any page runs its first request (child effects run before this component's).
installSessionExpiryHandler();

interface NavLink {
  href: string;
  label: string;
  show: (user: SessionUser) => boolean;
}

interface NavGroup {
  label: string;
  items: NavLink[];
}

type NavEntry = NavLink | NavGroup;

const isTenantUser = (user: SessionUser) => user.scope === 'TENANT_USER';
const isPlatformAdmin = (user: SessionUser) => user.scope === 'PLATFORM_ADMIN';
const isGroup = (entry: NavEntry): entry is NavGroup => 'items' in entry;

// Document-control pages share one menu so the header fits on one line.
const NAV: NavEntry[] = [
  { href: '/', label: 'Home', show: () => true },
  { href: '/platform-admin', label: 'Tenants', show: isPlatformAdmin },
  { href: '/workspace', label: 'My work', show: isTenantUser },
  {
    label: 'Documents',
    items: [
      { href: '/documents', label: 'Document register', show: () => true },
      { href: '/documents/approvals', label: 'Approvals', show: isTenantUser },
      { href: '/documents/change-requests', label: 'Change requests', show: () => true },
      { href: '/documents/periodic-reviews', label: 'Periodic reviews', show: () => true },
    ],
  },
  {
    label: 'Quality',
    items: [
      { href: '/audits', label: 'Audits', show: isTenantUser },
      { href: '/capa', label: 'Findings & CAPA', show: isTenantUser },
    ],
  },
  { href: '/forms', label: 'Forms', show: isTenantUser },
  { href: '/tenant-admin', label: 'Members', show: (user) => isTenantUser(user) && user.isTenantAdmin },
  { href: '/audit-logs', label: 'Audit log', show: canViewAuditLog },
];

/** The entries this user can see; a group with no visible links is dropped. */
function visibleNav(user: SessionUser): NavEntry[] {
  return NAV.flatMap((entry): NavEntry[] => {
    if (!isGroup(entry)) return entry.show(user) ? [entry] : [];
    const items = entry.items.filter((item) => item.show(user));
    return items.length > 0 ? [{ ...entry, items }] : [];
  });
}

/** The link for the current page: the longest href that matches the path. */
function activeHref(pathname: string, links: NavLink[]) {
  return links
    .filter((link) => pathname === link.href || pathname.startsWith(`${link.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
}

function NavMenu({ group, current }: { group: NavGroup; current: string | undefined }) {
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const containsCurrent = group.items.some((item) => item.href === current);

  // Close when clicking elsewhere or pressing Escape.
  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div className={styles.menu} ref={wrapper}>
      <button
        type="button"
        className={`${styles.link} ${styles.menuButton} ${containsCurrent ? styles.active : ''}`}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {group.label}
        <span className={styles.caret} aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className={styles.menuList}>
          {group.items.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`${styles.menuItem} ${item.href === current ? styles.menuItemActive : ''}`}
              aria-current={item.href === current ? 'page' : undefined}
              onClick={() => setOpen(false)}
            >
              {item.label}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export function AppHeader() {
  const pathname = usePathname();
  const isClient = useIsClient();
  const user = useCurrentUser();

  if (pathname.startsWith('/login')) return null;

  function signOut() {
    const scope = user?.scope;
    clearSession();
    window.location.assign(loginPathFor(scope));
  }

  // Until the user picks their own password, only the change-password page works.
  const entries = user && !user.mustChangePassword ? visibleNav(user) : [];
  const current = activeHref(pathname, entries.flatMap((entry) => (isGroup(entry) ? entry.items : [entry])));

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

        {entries.length > 0 && (
          <nav className={styles.nav} aria-label="Main">
            {entries.map((entry) =>
              isGroup(entry) ? (
                <NavMenu key={entry.label} group={entry} current={current} />
              ) : (
                <Link
                  key={entry.href}
                  href={entry.href}
                  className={`${styles.link} ${entry.href === current ? styles.active : ''}`}
                  aria-current={entry.href === current ? 'page' : undefined}
                >
                  {entry.label}
                </Link>
              ),
            )}
          </nav>
        )}

        <div className={styles.account}>
          {user ? (
            <>
              <span className={styles.identity}>
                <strong>{user.name ?? user.email}</strong>
                <small>{roleLabel(user)}</small>
              </span>
              <Link className={styles.password} href={CHANGE_PASSWORD_PATH}>Password</Link>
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
