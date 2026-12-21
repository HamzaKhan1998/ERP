'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import styles from './page.module.css';
import { apiGet } from './lib/api';
import type { MyQualityWork } from './quality/quality-client';
import { SessionUser, canViewAuditLog, fetchCurrentUser, tokenClaims, useIsClient, useStoredToken } from './lib/session';

// ---- Data shapes (only the fields this page reads) ----

interface DocumentRef { id: string; title: string; controlNumber: string }
interface Approval { id: string; type: 'REVIEWED_BY' | 'APPROVED_BY'; version: { id: string; versionLabel: string; document: DocumentRef } }
interface FormApproval { id: string; version: { revisionNumber: number; template: { controlNumber: string; title: string } }; submittedBy: { name: string } | null }
interface DueReview { id: string; versionLabel: string; nextReviewDate: string; document: DocumentRef }
interface ChangeRequest { id: string; status: string; createdAt: string; document: DocumentRef; requestedBy: { name: string; email: string } }
interface Notification { id: string; subject: string; status: string; queuedAt: string }
interface TrainingTask { id: string; title: string; status: string; dueDate: string | null; document: { title: string; controlNumber: string } }
interface DocumentSummary {
  id: string; title: string; controlNumber: string; status: string; createdById?: string | null;
  versions?: Array<{ assignments: Array<{ type: string; user: { id: string } }> }>;
}
interface AuditEntry { id: string; action: string; entityType: string; createdAt: string }
interface Tenant { id: string; name: string; subdomain: string; status: string; users: Array<{ email: string }>; _count?: { users: number } }

type Section<T> = { state: 'loading' } | { state: 'ready'; data: T } | { state: 'error'; message: string };
const LOADING = { state: 'loading' } as const;

function settle<T>(result: PromiseSettledResult<T>): Section<T> {
  return result.status === 'fulfilled'
    ? { state: 'ready', data: result.value }
    : { state: 'error', message: result.reason instanceof Error ? result.reason.message : 'Could not load' };
}

function dataOf<T>(section: Section<T[]>): T[] {
  return section.state === 'ready' ? section.data : [];
}

// ---- Helpers ----

const isReviewerDesignation = (designation?: string | null) => {
  const value = (designation ?? '').toLowerCase();
  return value.includes('general manager') || value.includes('management representative');
};

function greeting() {
  const hour = new Date().getHours();
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

const relativeFormat = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
function timeAgo(value: string) {
  const seconds = Math.round((new Date(value).getTime() - Date.now()) / 1000);
  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [['day', 86400], ['hour', 3600], ['minute', 60]];
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return relativeFormat.format(Math.round(seconds / size), unit);
  }
  return 'just now';
}

function shortDate(value: string | null) {
  return value ? new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : 'No due date';
}

function actionLabel(action: string) {
  const text = action.replaceAll('_', ' ').toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const isOverdue = (task: TrainingTask) => task.status !== 'COMPLETED' && task.dueDate !== null && new Date(task.dueDate) < new Date();

// ---- Page ----

export default function HomePage() {
  const isClient = useIsClient();
  const token = useStoredToken();

  // Render nothing until the browser has confirmed whether someone is signed in.
  if (!isClient) return <main className={styles.page} />;
  if (!token) return <SignedOutHome />;
  return <Dashboard key={token} token={token} />;
}

function SignedOutHome() {
  return (
    <main className={styles.page}>
      <section className={styles.welcome}>
        <div>
          <p className={styles.eyebrow}>Quality ERP</p>
          <h1>Controlled documents, approvals, and evidence in one place.</h1>
          <p className={styles.lead}>
            Prepare and approve procedures, manage changes and periodic reviews, capture quality records,
            and keep an audit trail for ISO and API standards.
          </p>
          <div className={styles.welcomeActions}>
            <Link className={styles.primaryButton} href="/login">Sign in to your company</Link>
            <Link className={styles.secondaryButton} href="/login/platform-admin">Platform Admin sign in</Link>
          </div>
        </div>
        <ul className={styles.featureList}>
          <li><strong>Document control</strong><span>Four-level hierarchy, revisions, and approval chains</span></li>
          <li><strong>Reviews and change</strong><span>Change requests and scheduled periodic reviews</span></li>
          <li><strong>Records and training</strong><span>Level 4 forms, evidence files, and release training</span></li>
        </ul>
      </section>
    </main>
  );
}

interface TenantData {
  approvals: Section<Approval[]>;
  formApprovals: Section<FormApproval[]>;
  reviews: Section<DueReview[]>;
  changes: Section<ChangeRequest[]>;
  notifications: Section<Notification[]>;
  training: Section<TrainingTask[]>;
  documents: Section<DocumentSummary[]>;
  activity: Section<AuditEntry[]>;
  quality: Section<MyQualityWork>;
}

interface PlatformData {
  tenants: Section<Tenant[]>;
  documents: Section<DocumentSummary[]>;
  changes: Section<ChangeRequest[]>;
  activity: Section<AuditEntry[]>;
}

function Dashboard({ token }: { token: string }) {
  const claims = useMemo(() => tokenClaims(token), [token]);
  const [profile, setProfile] = useState<SessionUser | null>(null);
  const [tenantData, setTenantData] = useState<TenantData | null>(null);
  const [platformData, setPlatformData] = useState<PlatformData | null>(null);
  const scope = claims?.scope;

  useEffect(() => {
    let cancelled = false;
    fetchCurrentUser()
      .then((user) => { if (!cancelled && user) setProfile(user); })
      .catch(() => { /* Keep the token-based identity. */ });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (scope === 'PLATFORM_ADMIN') {
      Promise.allSettled([
        apiGet<Tenant[]>('/platform-admin/tenants'),
        apiGet<DocumentSummary[]>('/documents'),
        apiGet<ChangeRequest[]>('/documents/change-requests'),
        apiGet<AuditEntry[]>('/audit-logs'),
      ]).then(([tenants, documents, changes, activity]) => {
        if (cancelled) return;
        setPlatformData({ tenants: settle(tenants), documents: settle(documents), changes: settle(changes), activity: settle(activity) });
      });
    } else if (scope === 'TENANT_USER') {
      Promise.allSettled([
        apiGet<Approval[]>('/documents/approvals'),
        apiGet<DueReview[]>('/documents/periodic-reviews/due'),
        apiGet<ChangeRequest[]>('/documents/change-requests'),
        apiGet<Notification[]>('/notifications'),
        apiGet<TrainingTask[]>('/training/tasks'),
        apiGet<DocumentSummary[]>('/documents'),
        // Only people allowed to read the audit log ask for it; the profile carries the designation.
        fetchCurrentUser().then((current) => (canViewAuditLog(current ?? claims) ? apiGet<AuditEntry[]>('/audit-logs') : [])),
        apiGet<FormApproval[]>('/forms/approvals'),
        apiGet<MyQualityWork>('/quality/my-work'),
      ]).then(([approvals, reviews, changes, notifications, training, documents, activity, formApprovals, quality]) => {
        if (cancelled) return;
        setTenantData({
          approvals: settle(approvals), formApprovals: settle(formApprovals), reviews: settle(reviews), changes: settle(changes),
          notifications: settle(notifications), training: settle(training), documents: settle(documents), activity: settle(activity),
          quality: settle(quality),
        });
      });
    }
    return () => { cancelled = true; };
  }, [scope, claims]);

  const user = profile ?? claims;
  if (!user) {
    return (
      <main className={styles.page}>
        <p className={styles.notice}>Your session could not be read. <Link href="/login">Sign in again</Link>.</p>
      </main>
    );
  }

  return user.scope === 'PLATFORM_ADMIN'
    ? <PlatformHome user={user} data={platformData} />
    : <TenantHome user={user} data={tenantData} />;
}

// ---- Shared building blocks ----

function Greeting({ user, subtitle, actions }: { user: SessionUser; subtitle: string; actions: Array<{ href: string; label: string }> }) {
  const firstName = user.name?.split(' ')[0] ?? user.email.split('@')[0];
  return (
    <header className={styles.greeting}>
      <div>
        <p className={styles.eyebrow}>{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        <h1>{greeting()}, {firstName}</h1>
        <p className={styles.lead}>{subtitle}</p>
      </div>
      <div className={styles.quickActions}>
        {actions.map((action, index) => (
          <Link key={action.href} className={index === 0 ? styles.primaryButton : styles.secondaryButton} href={action.href}>{action.label}</Link>
        ))}
      </div>
    </header>
  );
}

function StatCard<T>({ label, section, count, detail, href, tone }: {
  label: string;
  section: Section<T>;
  count: (data: T) => number;
  detail: (data: T, value: number) => string;
  href: string;
  tone?: (value: number, data: T) => 'attention' | 'calm';
}) {
  const value = section.state === 'ready' ? count(section.data) : null;
  const toneClass = section.state === 'ready' && value !== null && tone?.(value, section.data) === 'attention' ? styles.attention : '';
  return (
    <Link className={`${styles.statCard} ${toneClass}`} href={href}>
      <span className={styles.statLabel}>{label}</span>
      <strong className={styles.statValue}>{section.state === 'ready' ? value : section.state === 'loading' ? '–' : '!'}</strong>
      <small>
        {section.state === 'ready' && value !== null ? detail(section.data, value) : section.state === 'loading' ? 'Loading…' : 'Could not load'}
      </small>
    </Link>
  );
}

interface AttentionItem { key: string; label: string; detail: string; href: string; urgent?: boolean }

function AttentionList({ items, loading, failed, emptyText }: { items: AttentionItem[]; loading: boolean; failed: boolean; emptyText: string }) {
  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <div><p className={styles.sectionLabel}>Priorities</p><h2>Needs your attention</h2></div>
        {!loading && <span className={styles.badge}>{items.length}</span>}
      </div>
      {failed && <p className={styles.muted}>Some of your work could not be loaded, so this list may be incomplete.</p>}
      {loading ? <p className={styles.muted}>Loading your work…</p> : items.length === 0 ? (
        failed ? null : <p className={styles.empty}>{emptyText}</p>
      ) : (
        <ul className={styles.attentionList}>
          {items.slice(0, 8).map((item) => (
            <li key={item.key}>
              <Link href={item.href} className={item.urgent ? styles.urgent : undefined}>
                <strong>{item.label}</strong>
                <span>{item.detail}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {items.length > 8 && <p className={styles.muted}>And {items.length - 8} more.</p>}
    </section>
  );
}

function ActivityPanel({ section }: { section: Section<AuditEntry[]> }) {
  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <div><p className={styles.sectionLabel}>Audit trail</p><h2>Recent activity</h2></div>
        <Link className={styles.textLink} href="/audit-logs">View all</Link>
      </div>
      {section.state === 'loading' && <p className={styles.muted}>Loading…</p>}
      {section.state === 'error' && <p className={styles.muted}>Activity could not be loaded.</p>}
      {section.state === 'ready' && (section.data.length === 0 ? <p className={styles.empty}>No activity recorded yet.</p> : (
        <ol className={styles.activityList}>
          {section.data.slice(0, 6).map((entry) => (
            <li key={entry.id}>
              <span>{actionLabel(entry.action)}</span>
              <time dateTime={entry.createdAt} title={new Date(entry.createdAt).toLocaleString()}>{timeAgo(entry.createdAt)}</time>
            </li>
          ))}
        </ol>
      ))}
    </section>
  );
}

function RegisterPanel({ section }: { section: Section<DocumentSummary[]> }) {
  const documents = dataOf(section);
  const counts = [
    ['Published', documents.filter((d) => d.status === 'PUBLISHED').length],
    ['In review or approval', documents.filter((d) => d.status === 'PENDING_REVIEW' || d.status === 'PENDING_APPROVAL').length],
    ['Approved, not published', documents.filter((d) => d.status === 'APPROVED').length],
    ['Draft or returned', documents.filter((d) => d.status === 'DRAFT' || d.status === 'RETURNED_FOR_CORRECTION').length],
  ] as const;
  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <div><p className={styles.sectionLabel}>Document control</p><h2>Document register</h2></div>
        <Link className={styles.textLink} href="/documents">Open register</Link>
      </div>
      {section.state === 'loading' && <p className={styles.muted}>Loading…</p>}
      {section.state === 'error' && <p className={styles.muted}>Documents could not be loaded.</p>}
      {section.state === 'ready' && (
        <dl className={styles.register}>
          <div className={styles.registerTotal}><dt>Controlled documents</dt><dd>{documents.length}</dd></div>
          {counts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
      )}
    </section>
  );
}

// ---- Tenant user home ----

/** Whether the user prepares (or created) a document, so it comes back to them when returned. */
function preparesDocument(user: SessionUser, document: DocumentSummary) {
  const preparedBy = document.versions?.[0]?.assignments.find((assignment) => assignment.type === 'PREPARED_BY')?.user.id;
  return Boolean(user.id) && (user.id === preparedBy || user.id === document.createdById);
}

function TenantHome({ user, data }: { user: SessionUser; data: TenantData | null }) {
  const sections: TenantData = data ?? {
    approvals: LOADING, formApprovals: LOADING, reviews: LOADING, changes: LOADING, notifications: LOADING, training: LOADING, documents: LOADING, activity: LOADING, quality: LOADING,
  };
  const canReviewPeriodically = user.isTenantAdmin || isReviewerDesignation(user.designation);
  const reviewsChangeRequests = isReviewerDesignation(user.designation);
  const roleLabel = user.isTenantAdmin ? 'Tenant Admin' : user.designation ?? 'Team member';

  const approvals = dataOf(sections.approvals);
  const formApprovals = dataOf(sections.formApprovals);
  const training = dataOf(sections.training);
  const reviews = dataOf(sections.reviews);
  const changes = dataOf(sections.changes);
  const documents = dataOf(sections.documents);
  const quality = sections.quality.state === 'ready' ? sections.quality.data : null;
  const past = (value: string) => new Date(value) < new Date(new Date().toDateString());

  const attention: AttentionItem[] = [
    ...(quality?.toVerify ?? []).map((capa) => ({
      key: `capa-verify-${capa.id}`,
      label: `Verify ${capa.reference} · ${capa.finding.title}`,
      detail: `All actions for ${capa.finding.reference} are complete; check they were effective`,
      href: `/capa/${capa.findingId}`,
      urgent: true,
    })),
    ...(quality?.actions ?? []).map((action) => ({
      key: `capa-action-${action.id}`,
      label: `CAPA action: ${action.description}`,
      detail: `${action.capa.reference} · ${past(action.dueDate) ? 'overdue since' : 'due'} ${shortDate(action.dueDate)}`,
      href: `/capa/${action.capa.findingId}`,
      urgent: past(action.dueDate),
    })),
    ...(quality?.owned ?? []).map((capa) => ({
      key: `capa-owned-${capa.id}`,
      label: `${capa.reference} · ${capa.finding.title}`,
      detail: `You own this CAPA; ${past(capa.dueDate) ? 'overdue since' : 'due'} ${shortDate(capa.dueDate)}`,
      href: `/capa/${capa.findingId}`,
      urgent: past(capa.dueDate),
    })),
    ...(quality?.awaitingDecision ?? []).map((finding) => ({
      key: `finding-${finding.id}`,
      label: `Decide on ${finding.reference} · ${finding.title}`,
      detail: `Raised ${timeAgo(finding.raisedAt)}; open a CAPA or close it`,
      href: `/capa/${finding.id}`,
      urgent: finding.severity === 'MAJOR',
    })),
    ...(quality?.audits ?? []).map((audit) => ({
      key: `audit-${audit.id}`,
      label: `${audit.status === 'IN_PROGRESS' ? 'Audit in progress' : 'Upcoming audit'}: ${audit.reference} · ${audit.title}`,
      detail: audit.status === 'IN_PROGRESS' ? 'Record checklist results and raise findings' : `${audit.leadAuditorId === user.id ? 'You lead it' : 'You are on the team'}; planned ${shortDate(audit.plannedStart)}`,
      href: `/audits/${audit.id}`,
      urgent: audit.status === 'PLANNED' && past(audit.plannedStart),
    })),
    ...approvals.map((item) => ({
      key: `approval-${item.id}`,
      label: `${item.type === 'REVIEWED_BY' ? 'Review' : 'Approve'} ${item.version.document.controlNumber} · ${item.version.document.title}`,
      detail: `${item.version.versionLabel} is waiting for your ${item.type === 'REVIEWED_BY' ? 'review' : 'final approval'}`,
      href: '/documents/approvals',
      urgent: true,
    })),
    ...formApprovals.map((item) => ({
      key: `form-approval-${item.id}`,
      label: `Approve form ${item.version.template.controlNumber} · ${item.version.template.title}`,
      detail: `Revision ${item.version.revisionNumber} submitted by ${item.submittedBy?.name ?? 'a colleague'}`,
      href: '/documents/approvals',
      urgent: true,
    })),
    ...documents.filter((document) => document.status === 'RETURNED_FOR_CORRECTION' && preparesDocument(user, document)).map((document) => ({
      key: `returned-${document.id}`,
      label: `Correct ${document.controlNumber} · ${document.title}`,
      detail: 'Returned for correction; edit it and submit it again',
      href: `/documents/${document.id}`,
      urgent: true,
    })),
    ...training.filter(isOverdue).map((task) => ({
      key: `training-${task.id}`,
      label: task.title,
      detail: `Training overdue since ${shortDate(task.dueDate)}`,
      href: '/workspace',
      urgent: true,
    })),
    ...(canReviewPeriodically ? reviews.map((review) => ({
      key: `review-${review.id}`,
      label: `Periodic review: ${review.document.controlNumber} · ${review.document.title}`,
      detail: `Review due since ${shortDate(review.nextReviewDate)}`,
      href: '/documents/periodic-reviews',
    })) : []),
    ...(reviewsChangeRequests ? changes.filter((request) => request.status === 'SUBMITTED').map((request) => ({
      key: `change-${request.id}`,
      label: `Review change request for ${request.document.controlNumber}`,
      detail: `Raised by ${request.requestedBy.name} ${timeAgo(request.createdAt)}`,
      href: '/documents/change-requests',
    })) : []),
    ...(user.isTenantAdmin ? documents.filter((document) => document.status === 'APPROVED').map((document) => ({
      key: `publish-${document.id}`,
      label: `Publish ${document.controlNumber} · ${document.title}`,
      detail: 'Approved and ready to become the current version',
      href: `/documents/${document.id}`,
    })) : []),
    ...training.filter((task) => task.status !== 'COMPLETED' && !isOverdue(task)).map((task) => ({
      key: `training-${task.id}`,
      label: task.title,
      detail: `Training due ${shortDate(task.dueDate)}`,
      href: '/workspace',
    })),
  ];
  const attentionSources = [sections.approvals, sections.formApprovals, sections.training, sections.reviews, sections.changes, sections.documents, sections.quality];
  const attentionLoading = [sections.approvals, sections.training].some((section) => section.state === 'loading');
  const attentionFailed = attentionSources.some((section) => section.state === 'error');

  const actions = [
    { href: '/documents/procedures/new', label: 'New procedure' },
    { href: '/documents/change-requests/new', label: 'Raise change request' },
    { href: '/forms', label: 'Complete a form' },
    { href: '/capa?report=1', label: 'Report a problem' },
    ...(user.isTenantAdmin ? [{ href: '/tenant-admin', label: 'Manage members' }] : []),
  ];

  return (
    <main className={styles.page}>
      <div className={styles.container}>
        <Greeting user={user} subtitle={`${user.tenant?.name ?? 'Your company'} · ${roleLabel}`} actions={actions} />

        <section className={styles.stats} aria-label="Your work">
          <StatCard label="Awaiting your review or approval" section={sections.approvals} href="/documents/approvals"
            count={(items) => items.length + formApprovals.length}
            detail={(items, value) => {
              if (!value) return 'Nothing waiting for you';
              const reviews = items.filter((item) => item.type === 'REVIEWED_BY').length;
              return [reviews && `${reviews} to review`, items.length - reviews && `${items.length - reviews} to approve`, formApprovals.length && `${formApprovals.length} ${formApprovals.length === 1 ? 'form' : 'forms'}`].filter(Boolean).join(' · ');
            }}
            tone={(value) => (value > 0 ? 'attention' : 'calm')} />
          <StatCard label="Training to complete" section={sections.training} href="/workspace"
            count={(tasks) => tasks.filter((task) => task.status !== 'COMPLETED').length}
            detail={(tasks, value) => { const overdue = tasks.filter(isOverdue).length; return overdue ? `${overdue} overdue` : value ? 'All on schedule' : 'Nothing assigned'; }}
            tone={(_, tasks) => (tasks.some(isOverdue) ? 'attention' : 'calm')} />
          <StatCard label="Unread updates" section={sections.notifications} href="/workspace"
            count={(items) => items.filter((item) => item.status !== 'READ').length}
            detail={(_, value) => (value ? 'Document releases to read' : 'You are up to date')} />
          {canReviewPeriodically && (
            <StatCard label="Periodic reviews due" section={sections.reviews} href="/documents/periodic-reviews"
              count={(items) => items.length}
              detail={(_, value) => (value ? 'Documents need a review decision' : 'No reviews due')}
              tone={(value) => (value > 0 ? 'attention' : 'calm')} />
          )}
          {reviewsChangeRequests ? (
            <StatCard label="Change requests to review" section={sections.changes} href="/documents/change-requests"
              count={(items) => items.filter((item) => item.status === 'SUBMITTED').length}
              detail={(_, value) => (value ? 'Awaiting your relevance decision' : 'None waiting')}
              tone={(value) => (value > 0 ? 'attention' : 'calm')} />
          ) : (
            <StatCard label="Your open change requests" section={sections.changes} href="/documents/change-requests"
              count={(items) => items.filter((item) => item.requestedBy.email === user.email && (item.status === 'SUBMITTED' || item.status === 'ACCEPTED_FOR_CHANGE')).length}
              detail={(_, value) => (value ? 'Submitted or accepted, not yet incorporated' : 'None in progress')} />
          )}
          {user.isTenantAdmin && (
            <StatCard label="Ready to publish" section={sections.documents} href="/documents"
              count={(items) => items.filter((item) => item.status === 'APPROVED').length}
              detail={(_, value) => (value ? 'Approved versions to release' : 'Nothing to publish')}
              tone={(value) => (value > 0 ? 'attention' : 'calm')} />
          )}
        </section>

        <div className={styles.columns}>
          <AttentionList items={attention} loading={attentionLoading} failed={attentionFailed} emptyText="You're all caught up. Nothing needs your action right now." />
          <div className={styles.sideColumn}>
            <RegisterPanel section={sections.documents} />
            {canViewAuditLog(user) && <ActivityPanel section={sections.activity} />}
          </div>
        </div>
      </div>
    </main>
  );
}

// ---- Platform Admin home ----

function PlatformHome({ user, data }: { user: SessionUser; data: PlatformData | null }) {
  const sections: PlatformData = data ?? { tenants: LOADING, documents: LOADING, changes: LOADING, activity: LOADING };
  const tenants = dataOf(sections.tenants);

  const attention: AttentionItem[] = [
    ...tenants.filter((tenant) => tenant.users.length === 0 && tenant.status !== 'SUSPENDED').map((tenant) => ({
      key: `admin-${tenant.id}`,
      label: `${tenant.name} has no Tenant Admin`,
      detail: `Assign one so ${tenant.subdomain}.erp.local can manage its members`,
      href: '/platform-admin',
      urgent: true,
    })),
    ...tenants.filter((tenant) => tenant.status === 'ONBOARDING').map((tenant) => ({
      key: `onboarding-${tenant.id}`,
      label: `${tenant.name} is still onboarding`,
      detail: 'Activate the tenant when setup is complete',
      href: '/platform-admin',
    })),
  ];

  return (
    <main className={styles.page}>
      <div className={styles.container}>
        <Greeting user={user} subtitle="Platform Admin · All client tenants" actions={[{ href: '/platform-admin', label: 'Manage tenants' }, { href: '/audit-logs', label: 'Audit log' }]} />

        <section className={styles.stats} aria-label="Platform summary">
          <StatCard label="Client tenants" section={sections.tenants} href="/platform-admin"
            count={(items) => items.length}
            detail={(items) => `${items.filter((tenant) => tenant.status === 'ACTIVE').length} active`} />
          <StatCard label="Onboarding" section={sections.tenants} href="/platform-admin"
            count={(items) => items.filter((tenant) => tenant.status === 'ONBOARDING').length}
            detail={(_, value) => (value ? 'Tenants not yet active' : 'None in progress')} />
          <StatCard label="Without a Tenant Admin" section={sections.tenants} href="/platform-admin"
            count={(items) => items.filter((tenant) => tenant.users.length === 0 && tenant.status !== 'SUSPENDED').length}
            detail={(_, value) => (value ? 'Assign an admin to each' : 'Every tenant has an admin')}
            tone={(value) => (value > 0 ? 'attention' : 'calm')} />
          <StatCard label="Suspended" section={sections.tenants} href="/platform-admin"
            count={(items) => items.filter((tenant) => tenant.status === 'SUSPENDED').length}
            detail={(_, value) => (value ? 'Users cannot sign in' : 'No suspended tenants')} />
          <StatCard label="Change requests open" section={sections.changes} href="/documents/change-requests"
            count={(items) => items.filter((item) => item.status === 'SUBMITTED' || item.status === 'ACCEPTED_FOR_CHANGE').length}
            detail={() => 'Across all tenants'} />
        </section>

        <div className={styles.columns}>
          <AttentionList items={attention} loading={sections.tenants.state === 'loading'} failed={sections.tenants.state === 'error'} emptyText="Every tenant is active and has a Tenant Admin." />
          <div className={styles.sideColumn}>
            <RegisterPanel section={sections.documents} />
            <ActivityPanel section={sections.activity} />
          </div>
        </div>
      </div>
    </main>
  );
}
