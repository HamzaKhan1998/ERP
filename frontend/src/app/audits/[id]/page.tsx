'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import styles from '../../quality/quality.module.css';
import { apiGet } from '../../lib/api';
import { useCurrentUser } from '../../lib/session';
import {
  AUDIT_STATUS_LABEL,
  AUDIT_TYPE_LABEL,
  AuditDetail,
  AuditStatus,
  CAPA_STATUS_LABEL,
  ChecklistItem,
  ChecklistResult,
  FINDING_STATUS_LABEL,
  FindingSeverity,
  RESULT_LABEL,
  SEVERITY_LABEL,
  errorMessage,
  LONG_TEXT,
  SHORT_TEXT,
  formatDate,
  isQualityLead,
  qualityRequest,
} from '../../quality/quality-client';

const STEPS: Array<[AuditStatus, string]> = [['PLANNED', 'Planned'], ['IN_PROGRESS', 'In progress'], ['REPORTED', 'Report issued'], ['CLOSED', 'Closed']];

const RESULT_CHIP: Record<ChecklistResult, string> = {
  CONFORMS: styles.good,
  NONCONFORMITY: styles.bad,
  OBSERVATION: styles.warn,
  NOT_APPLICABLE: '',
};

export default function AuditDetailPage() {
  const { id } = useParams<{ id: string }>();
  const user = useCurrentUser();
  const [audit, setAudit] = useState<AuditDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [raisingFor, setRaisingFor] = useState<ChecklistItem | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const load = useCallback(() => {
    apiGet<AuditDetail>(`/audits/${id}`).then(setAudit).catch((reason) => setLoadError(errorMessage(reason, 'Audit could not be loaded')));
  }, [id]);
  useEffect(load, [load]);

  if (loadError) return <main className={styles.page}><div className={`${styles.notice} ${styles.error}`}>{loadError}</div></main>;
  if (!audit || !user) return <main className={styles.page}><p className={styles.empty}>Loading audit…</p></main>;

  const lead = isQualityLead(user);
  const isLeadAuditor = audit.leadAuditorId === user.id;
  const onTeam = isLeadAuditor || audit.team.some((member) => member.user.id === user.id) || lead;
  const canRun = isLeadAuditor || lead;
  const inProgress = audit.status === 'IN_PROGRESS';
  const findingFor = (itemId: string) => audit.findings.filter((finding) => finding.checklistItemId === itemId);
  const unanswered = audit.checklist.filter((item) => !item.result).length;
  const unraised = audit.checklist.filter((item) => item.result === 'NONCONFORMITY' && findingFor(item.id).length === 0).length;
  const openFindings = audit.findings.filter((finding) => finding.status !== 'CLOSED');

  async function act(path: string, body: unknown, success: string) {
    setBusy(true);
    setNotice(null);
    try {
      setAudit(await qualityRequest<AuditDetail>(path, 'POST', body));
      setNotice({ text: success });
      return true;
    } catch (reason) {
      setNotice({ text: errorMessage(reason, 'That did not work'), error: true });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function saveItem(item: ChecklistItem, change: { result?: ChecklistResult | null; notes?: string }) {
    try {
      const updated = await qualityRequest<ChecklistItem>(`/audits/${audit!.id}/checklist/${item.id}`, 'PUT', change);
      setAudit((current) => current && { ...current, checklist: current.checklist.map((entry) => (entry.id === updated.id ? updated : entry)) });
    } catch (reason) {
      setNotice({ text: errorMessage(reason, 'Result could not be saved'), error: true });
    }
  }

  async function raiseFinding(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      await qualityRequest('/findings', 'POST', {
        source: 'AUDIT',
        auditId: audit!.id,
        checklistItemId: raisingFor?.id,
        severity: form.get('severity'),
        title: String(form.get('title')).trim(),
        description: String(form.get('description')).trim(),
        evidence: String(form.get('evidence') ?? '').trim() || undefined,
      });
      setRaisingFor(null);
      setNotice({ text: 'Finding raised.' });
      load();
    } catch (reason) {
      setNotice({ text: errorMessage(reason, 'Finding could not be raised'), error: true });
    } finally {
      setBusy(false);
    }
  }

  const stepIndex = STEPS.findIndex(([status]) => status === audit.status);

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>{audit.reference} · {AUDIT_TYPE_LABEL[audit.type]} audit</p>
          <h1>{audit.title}</h1>
          <p className={styles.lede}>{audit.auditee} · planned {formatDate(audit.plannedStart)}{audit.plannedEnd ? ` – ${formatDate(audit.plannedEnd)}` : ''}</p>
        </div>
        <div className={`${styles.headerActions} ${styles.noPrint}`}>
          <Link className={styles.secondaryButton} href="/audits">All audits</Link>
          {(audit.status === 'REPORTED' || audit.status === 'CLOSED') && (
            <button type="button" className={styles.secondaryButton} onClick={() => window.print()}>Print report</button>
          )}
          {lead && audit.status === 'PLANNED' && <Link className={styles.secondaryButton} href={`/audits/new?edit=${audit.id}`}>Edit plan</Link>}
          {lead && (audit.status === 'PLANNED' || inProgress) && audit.findings.length === 0 && (
            <button type="button" className={styles.dangerButton} onClick={() => setCancelling(true)}>Cancel audit</button>
          )}
          {canRun && audit.status === 'PLANNED' && (
            <button type="button" className={styles.primaryButton} disabled={busy} onClick={() => act(`/audits/${audit.id}/start`, {}, 'Audit started. Record a result for each checklist question.')}>Start audit</button>
          )}
        </div>
      </header>

      {notice && <div className={`${styles.notice} ${notice.error ? styles.error : ''}`} role={notice.error ? 'alert' : 'status'}>{notice.text}</div>}

      <div className={styles.body}>
        {audit.status === 'CANCELLED' ? (
          <div className={`${styles.callout} ${styles.calloutWarn}`}>
            <strong>Cancelled {formatDate(audit.cancelledAt)}</strong>
            <p className={styles.prose}>{audit.cancelReason}</p>
          </div>
        ) : (
          <ol className={`${styles.steps} ${styles.noPrint}`} aria-label="Audit progress">
            {STEPS.map(([status, label], index) => (
              <li key={status} className={index < stepIndex ? styles.stepDone : index === stepIndex ? styles.stepCurrent : ''} aria-current={index === stepIndex ? 'step' : undefined}>
                {index + 1}. {label}
              </li>
            ))}
          </ol>
        )}

        {cancelling && (
          <form
            className={`${styles.panel} ${styles.form}`}
            onSubmit={async (event) => {
              event.preventDefault();
              const reason = String(new FormData(event.currentTarget).get('reason')).trim();
              if (await act(`/audits/${audit.id}/cancel`, { reason }, 'Audit cancelled.')) setCancelling(false);
            }}
          >
            <label><span>Reason for cancelling</span><textarea name="reason" rows={2} required maxLength={LONG_TEXT} /></label>
            <div className={styles.actions}>
              <button type="button" className={styles.secondaryButton} onClick={() => setCancelling(false)}>Keep audit</button>
              <button type="submit" className={styles.dangerButton} disabled={busy}>Cancel audit</button>
            </div>
          </form>
        )}

        <section className={styles.panel}>
          <dl className={styles.facts}>
            <div><dt>Status</dt><dd>{AUDIT_STATUS_LABEL[audit.status]}</dd></div>
            <div><dt>Lead auditor</dt><dd>{audit.leadAuditor.name}</dd></div>
            <div><dt>Audit team</dt><dd>{audit.team.length ? audit.team.map((member) => member.user.name).join(', ') : '—'}</dd></div>
            <div><dt>Started</dt><dd>{formatDate(audit.startedAt)}</dd></div>
            <div><dt>Report issued</dt><dd>{formatDate(audit.reportIssuedAt)}</dd></div>
            <div><dt>Closed</dt><dd>{formatDate(audit.closedAt)}</dd></div>
          </dl>
          <div className={styles.section}><span className={styles.label}>Scope</span><p className={styles.prose}>{audit.scope}</p></div>
          {audit.criteria && <div className={styles.section}><span className={styles.label}>Criteria</span><p className={styles.prose}>{audit.criteria}</p></div>}
        </section>

        <section className={styles.panel}>
          <h2>Checklist</h2>
          {audit.status === 'PLANNED' && <p className={`${styles.hint} ${styles.noPrint}`}>Results can be recorded once the audit is started.</p>}
          {inProgress && onTeam && (
            <p className={`${styles.hint} ${styles.noPrint}`} style={{ marginBottom: 12 }}>
              Choose a result for each question; notes save when you leave the box. Raise a finding for every nonconformity (and any observation worth tracking).
            </p>
          )}
          <div className={styles.tableWrap}>
            <table className={`${styles.table} ${styles.stackTable}`}>
              <thead><tr><th>#</th><th>Clause</th><th>Question</th><th>Result</th><th>Notes / objective evidence</th><th>Finding</th></tr></thead>
              <tbody>
                {audit.checklist.map((item, index) => {
                  const findings = findingFor(item.id);
                  const editable = inProgress && onTeam;
                  return (
                    <tr key={item.id}>
                      <td className={styles.reference}>
                        <span className={styles.phoneOnly}>Question </span>{index + 1}
                        <span className={styles.phoneOnly}>{item.clause ? ` · Clause ${item.clause}` : ''}</span>
                      </td>
                      <td className={styles.wideOnly}>{item.clause ?? '—'}</td>
                      <td style={{ minWidth: 200 }}>{item.requirement}</td>
                      <td data-label="Result">
                        {editable ? (
                          <select
                            className={styles.input}
                            aria-label={`Result for question ${index + 1}`}
                            value={item.result ?? ''}
                            onChange={(event) => saveItem(item, { result: (event.target.value || null) as ChecklistResult | null })}
                          >
                            <option value="" disabled={findings.length > 0}>— Not checked —</option>
                            {(Object.keys(RESULT_LABEL) as ChecklistResult[]).map((value) => (
                              // A question with a finding must stay a nonconformity or observation.
                              <option key={value} value={value} disabled={findings.length > 0 && value !== 'NONCONFORMITY' && value !== 'OBSERVATION'}>{RESULT_LABEL[value]}</option>
                            ))}
                          </select>
                        ) : item.result ? (
                          <span className={`${styles.chip} ${RESULT_CHIP[item.result]}`}>{RESULT_LABEL[item.result]}</span>
                        ) : '—'}
                      </td>
                      <td data-label="Notes / objective evidence" style={{ minWidth: 200 }}>
                        {editable ? (
                          <textarea
                            className={styles.input}
                            rows={2}
                            maxLength={LONG_TEXT}
                            aria-label={`Notes for question ${index + 1}`}
                            defaultValue={item.notes ?? ''}
                            onBlur={(event) => { if (event.target.value !== (item.notes ?? '')) saveItem(item, { notes: event.target.value }); }}
                          />
                        ) : <span className={styles.prose}>{item.notes ?? ''}</span>}
                      </td>
                      <td data-label="Finding">
                        {findings.map((finding) => (
                          <Link key={finding.id} className={styles.rowLink} href={`/capa/${finding.id}`} style={{ display: 'block' }}>{finding.reference}</Link>
                        ))}
                        {editable && (item.result === 'NONCONFORMITY' || item.result === 'OBSERVATION') && findings.length === 0 && (
                          <button type="button" className={`${styles.linkButton} ${styles.noPrint}`} onClick={() => setRaisingFor(item)}>Raise finding</button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {raisingFor && (
          <form className={`${styles.panel} ${styles.form}`} onSubmit={raiseFinding}>
            <h2>Raise a finding</h2>
            <p className={styles.muted}>Against: {raisingFor.clause ? `${raisingFor.clause} — ` : ''}{raisingFor.requirement}</p>
            <div className={styles.grid2}>
              <label>
                <span>Severity</span>
                <select name="severity" defaultValue={raisingFor.result === 'OBSERVATION' ? 'OBSERVATION' : 'MINOR'}>
                  {(Object.keys(SEVERITY_LABEL) as FindingSeverity[]).map((value) => <option key={value} value={value}>{SEVERITY_LABEL[value]}</option>)}
                </select>
              </label>
              <label><span>Title</span><input name="title" required maxLength={SHORT_TEXT} placeholder="Short statement of the nonconformity" /></label>
            </div>
            <label><span>Description (requirement not met)</span><textarea name="description" rows={3} required maxLength={LONG_TEXT} defaultValue={raisingFor.notes ?? ''} /></label>
            <label><span>Objective evidence</span><textarea name="evidence" rows={2} maxLength={LONG_TEXT} placeholder="Records, samples, or interviews that show it" /></label>
            <div className={styles.actions}>
              <button type="button" className={styles.secondaryButton} onClick={() => setRaisingFor(null)}>Cancel</button>
              <button type="submit" className={styles.primaryButton} disabled={busy}>Raise finding</button>
            </div>
          </form>
        )}

        <section className={styles.panel}>
          <h2>Findings</h2>
          {audit.findings.length === 0 ? (
            <p className={styles.muted}>No findings raised{inProgress ? ' yet' : ''}.</p>
          ) : (
            <div className={styles.tableWrap}>
              <table className={`${styles.table} ${styles.stackTable}`}>
                <thead><tr><th>Finding</th><th>Severity</th><th>Status</th><th>CAPA</th></tr></thead>
                <tbody>
                  {audit.findings.map((finding) => (
                    <tr key={finding.id}>
                      <td><span className={styles.reference}>{finding.reference}</span><Link className={styles.rowLink} href={`/capa/${finding.id}`}>{finding.title}</Link></td>
                      <td data-label="Severity"><span className={`${styles.chip} ${finding.severity === 'MAJOR' ? styles.bad : finding.severity === 'MINOR' ? styles.warn : ''}`}>{SEVERITY_LABEL[finding.severity]}</span></td>
                      <td data-label="Status">{FINDING_STATUS_LABEL[finding.status]}</td>
                      <td data-label="CAPA">{finding.capa ? `${finding.capa.reference} · ${CAPA_STATUS_LABEL[finding.capa.status]} · due ${formatDate(finding.capa.dueDate)}` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {inProgress && canRun && (
          <form
            className={`${styles.panel} ${styles.form} ${styles.noPrint}`}
            onSubmit={(event) => {
              event.preventDefault();
              const conclusion = String(new FormData(event.currentTarget).get('conclusion')).trim();
              act(`/audits/${audit.id}/report`, { conclusion }, 'Audit report issued. Findings now go through CAPA.');
            }}
          >
            <h2>Issue the audit report</h2>
            {(unanswered > 0 || unraised > 0) && (
              <div className={`${styles.callout} ${styles.calloutWarn}`}>
                {unanswered > 0 && <span>{unanswered} checklist question{unanswered === 1 ? ' still needs' : 's still need'} a result.</span>}
                {unraised > 0 && <span>{unraised} nonconformit{unraised === 1 ? 'y needs' : 'ies need'} a finding.</span>}
              </div>
            )}
            <label><span>Conclusion</span><textarea name="conclusion" rows={4} required maxLength={LONG_TEXT} placeholder="Overall effectiveness of the audited area, strengths, and the main findings" /></label>
            <div className={styles.actions}>
              <button type="submit" className={styles.primaryButton} disabled={busy || unanswered > 0 || unraised > 0}>Issue report</button>
            </div>
          </form>
        )}

        {audit.conclusion && (
          <section className={styles.panel}>
            <h2>Audit conclusion</h2>
            <p className={styles.prose}>{audit.conclusion}</p>
            {audit.status === 'REPORTED' && canRun && (
              <div className={`${styles.section} ${styles.noPrint}`}>
                {openFindings.length > 0 ? (
                  <p className={styles.muted}>The audit can be closed once all findings are closed ({openFindings.length} open: {openFindings.map((finding) => finding.reference).join(', ')}).</p>
                ) : (
                  <div className={styles.actions}>
                    <button type="button" className={styles.primaryButton} disabled={busy} onClick={() => act(`/audits/${audit.id}/close`, {}, 'Audit closed.')}>Close audit</button>
                  </div>
                )}
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
