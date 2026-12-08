'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import styles from '../quality/quality.module.css';
import { useApiGet } from '../lib/api';
import { useCurrentUser } from '../lib/session';
import {
  AUDIT_STATUS_LABEL,
  AUDIT_TYPE_LABEL,
  AuditListItem,
  AuditStatus,
  formatDate,
  isOverdue,
  isQualityLead,
} from '../quality/quality-client';

const STATUS_CHIP: Record<AuditStatus, string> = {
  PLANNED: styles.info,
  IN_PROGRESS: styles.warn,
  REPORTED: styles.warn,
  CLOSED: styles.good,
  CANCELLED: '',
};

type Filter = 'ALL' | 'OPEN' | 'CLOSED';

export default function AuditProgrammePage() {
  const user = useCurrentUser();
  const audits = useApiGet<AuditListItem[]>('/audits');
  const [filter, setFilter] = useState<Filter>('OPEN');

  const rows = audits.state === 'ready' ? audits.data : [];
  const visible = rows.filter((audit) =>
    filter === 'ALL' ? true : filter === 'CLOSED' ? audit.status === 'CLOSED' || audit.status === 'CANCELLED' : audit.status !== 'CLOSED' && audit.status !== 'CANCELLED');

  // Group by the year of the planned start: the audit programme is planned year by year.
  const byYear = useMemo(() => {
    const groups = new Map<number, AuditListItem[]>();
    for (const audit of visible) {
      const year = new Date(audit.plannedStart).getFullYear();
      groups.set(year, [...(groups.get(year) ?? []), audit]);
    }
    return [...groups.entries()].sort(([a], [b]) => b - a);
  }, [visible]);

  const thisYear = new Date().getFullYear();
  const stats = {
    planned: rows.filter((audit) => new Date(audit.plannedStart).getFullYear() === thisYear && audit.status !== 'CANCELLED').length,
    inProgress: rows.filter((audit) => audit.status === 'IN_PROGRESS').length,
    late: rows.filter((audit) => audit.status === 'PLANNED' && isOverdue(audit.plannedStart)).length,
    openFindings: rows.reduce((sum, audit) => sum + audit.findings.filter((finding) => finding.status !== 'CLOSED').length, 0),
  };

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Quality · Audits</p>
          <h1>Audit programme</h1>
          <p className={styles.lede}>Plan internal, certification, supplier, and customer audits; record checklist results; raise findings; and issue the audit report.</p>
        </div>
        {isQualityLead(user) && (
          <div className={styles.headerActions}>
            <Link className={styles.primaryButton} href="/audits/new">Plan an audit</Link>
          </div>
        )}
      </header>

      {audits.state === 'error' && <div className={`${styles.notice} ${styles.error}`}>{audits.message}</div>}

      <section className={styles.stats}>
        <div className={styles.stat}><strong>{stats.planned}</strong><span>Audits in {thisYear}</span></div>
        <div className={styles.stat}><strong>{stats.inProgress}</strong><span>In progress</span></div>
        <div className={`${styles.stat} ${stats.late ? styles.statWarn : ''}`}><strong>{stats.late}</strong><span>Past planned start, not started</span></div>
        <div className={`${styles.stat} ${stats.openFindings ? styles.statWarn : ''}`}><strong>{stats.openFindings}</strong><span>Open audit findings</span></div>
      </section>

      <section className={`${styles.body}`}>
        <div className={styles.panel}>
          <div className={styles.filters} role="group" aria-label="Show">
            {(['OPEN', 'CLOSED', 'ALL'] as Filter[]).map((value) => (
              <button
                key={value}
                type="button"
                className={`${styles.filter} ${filter === value ? styles.filterActive : ''}`}
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
              >
                {value === 'OPEN' ? 'Open' : value === 'CLOSED' ? 'Closed & cancelled' : 'All'}
              </button>
            ))}
          </div>

          {audits.state === 'loading' && <p className={styles.empty}>Loading audits…</p>}
          {audits.state === 'ready' && visible.length === 0 && (
            <p className={styles.empty}>
              {rows.length === 0 ? (isQualityLead(user) ? 'No audits yet. Plan the first audit of your programme.' : 'No audits have been planned yet.') : 'No audits match this filter.'}
            </p>
          )}

          {byYear.map(([year, items]) => (
            <div key={year}>
              <p className={styles.yearHeading}>{year}</p>
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr><th>Audit</th><th>Type</th><th>Auditee</th><th>Planned</th><th>Lead auditor</th><th>Findings</th><th>Status</th></tr>
                  </thead>
                  <tbody>
                    {items.map((audit) => {
                      const open = audit.findings.filter((finding) => finding.status !== 'CLOSED').length;
                      const late = audit.status === 'PLANNED' && isOverdue(audit.plannedStart);
                      return (
                        <tr key={audit.id}>
                          <td>
                            <span className={styles.reference}>{audit.reference}</span>
                            <Link className={styles.rowLink} href={`/audits/${audit.id}`}>{audit.title}</Link>
                          </td>
                          <td>{AUDIT_TYPE_LABEL[audit.type]}</td>
                          <td>{audit.auditee}</td>
                          <td>
                            {formatDate(audit.plannedStart)}
                            {late && <><br /><span className={`${styles.chip} ${styles.bad}`}>Not started</span></>}
                          </td>
                          <td>{audit.leadAuditor.name}</td>
                          <td>{audit.findings.length ? `${audit.findings.length} (${open} open)` : '—'}</td>
                          <td><span className={`${styles.chip} ${STATUS_CHIP[audit.status]}`}>{AUDIT_STATUS_LABEL[audit.status]}</span></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
