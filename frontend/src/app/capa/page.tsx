'use client';

import Link from 'next/link';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import styles from '../quality/quality.module.css';
import { DocumentChoice, apiGet, documentOption, useApiGet } from '../lib/api';
import { useCurrentUser, useQueryParam } from '../lib/session';
import { SearchSelect } from '../components/search-select';
import {
  CAPA_STATUS_LABEL,
  FINDING_STATUS_LABEL,
  FindingDetail,
  FindingListItem,
  FindingSeverity,
  FindingSource,
  SEVERITY_LABEL,
  SOURCE_LABEL,
  errorMessage,
  formatDate,
  isOverdue,
  isQualityLead,
  LONG_TEXT,
  SHORT_TEXT,
  qualityRequest,
  uploadFindingEvidence,
} from '../quality/quality-client';

type SourceFilter = 'ALL' | FindingSource;
type StatusFilter = 'OPEN' | 'CLOSED' | 'ALL';

/** Sources anyone can report from this page; audit findings are raised from the audit. */
const REPORTABLE: Array<Exclude<FindingSource, 'AUDIT'>> = ['NONCONFORMANCE', 'CUSTOMER_COMPLAINT', 'SUPPLIER_ISSUE'];

function statusChip(finding: FindingListItem) {
  if (finding.status === 'CLOSED') return { label: 'Closed', className: styles.good };
  if (!finding.capa) return { label: 'Awaiting CAPA decision', className: styles.info };
  if (finding.capa.status === 'PENDING_VERIFICATION') return { label: CAPA_STATUS_LABEL.PENDING_VERIFICATION, className: styles.warn };
  if (isOverdue(finding.capa.dueDate)) return { label: 'CAPA overdue', className: styles.bad };
  return { label: FINDING_STATUS_LABEL[finding.status], className: styles.warn };
}

export default function CapaRegisterPage() {
  const user = useCurrentUser();
  const startReporting = useQueryParam('report') === '1';
  const [findings, setFindings] = useState<FindingListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [source, setSource] = useState<SourceFilter>('ALL');
  const [status, setStatus] = useState<StatusFilter>('OPEN');
  const [reportingChoice, setReporting] = useState<boolean | null>(null);
  // ?report=1 (from the home page) opens the form; after that the buttons decide.
  const reporting = reportingChoice ?? startReporting;

  const load = useCallback(() => {
    apiGet<FindingListItem[]>('/findings').then(setFindings).catch((reason) => setError(errorMessage(reason, 'Findings could not be loaded')));
  }, []);
  useEffect(load, [load]);

  const rows = findings ?? [];
  const visible = rows.filter((finding) =>
    (source === 'ALL' || finding.source === source) &&
    (status === 'ALL' || (status === 'CLOSED' ? finding.status === 'CLOSED' : finding.status !== 'CLOSED')));

  const year = new Date().getFullYear();
  const stats = {
    open: rows.filter((finding) => finding.status !== 'CLOSED').length,
    noCapa: rows.filter((finding) => finding.status === 'OPEN').length,
    overdue: rows.filter((finding) => finding.capa?.status === 'OPEN' && isOverdue(finding.capa.dueDate)).length,
    verify: rows.filter((finding) => finding.capa?.status === 'PENDING_VERIFICATION').length,
    closed: rows.filter((finding) => finding.closedAt && new Date(finding.closedAt).getFullYear() === year).length,
  };

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Quality · Findings &amp; CAPA</p>
          <h1>Findings &amp; CAPA</h1>
          <p className={styles.lede}>Every nonconformance, customer complaint, supplier issue, and audit finding in one register, each tracked through containment, root cause, corrective action, and an effectiveness check.</p>
        </div>
        <div className={styles.headerActions}>
          {!reporting && <button type="button" className={styles.primaryButton} onClick={() => setReporting(true)}>Report a problem</button>}
        </div>
      </header>

      {error && <div className={`${styles.notice} ${styles.error}`}>{error}</div>}

      <section className={styles.stats}>
        <div className={styles.stat}><strong>{stats.open}</strong><span>Open findings</span></div>
        <div className={`${styles.stat} ${stats.noCapa ? styles.statWarn : ''}`}><strong>{stats.noCapa}</strong><span>Waiting for a CAPA decision</span></div>
        <div className={`${styles.stat} ${stats.overdue ? styles.statWarn : ''}`}><strong>{stats.overdue}</strong><span>CAPAs past due date</span></div>
        <div className={styles.stat}><strong>{stats.verify}</strong><span>Awaiting verification</span></div>
        <div className={styles.stat}><strong>{stats.closed}</strong><span>Closed in {year}</span></div>
      </section>

      <div className={styles.body}>
        {reporting && <ReportProblemForm onCancel={() => setReporting(false)} />}

        <section className={styles.panel}>
          <div className={styles.filters} role="group" aria-label="Source">
            {(['ALL', 'AUDIT', 'NONCONFORMANCE', 'CUSTOMER_COMPLAINT', 'SUPPLIER_ISSUE'] as SourceFilter[]).map((value) => (
              <button key={value} type="button" aria-pressed={source === value} className={`${styles.filter} ${source === value ? styles.filterActive : ''}`} onClick={() => setSource(value)}>
                {value === 'ALL' ? 'All sources' : `${SOURCE_LABEL[value]}s`}
              </button>
            ))}
          </div>
          <div className={styles.filters} role="group" aria-label="Status">
            {(['OPEN', 'CLOSED', 'ALL'] as StatusFilter[]).map((value) => (
              <button key={value} type="button" aria-pressed={status === value} className={`${styles.filter} ${status === value ? styles.filterActive : ''}`} onClick={() => setStatus(value)}>
                {value === 'OPEN' ? 'Open' : value === 'CLOSED' ? 'Closed' : 'All'}
              </button>
            ))}
          </div>

          {!findings && !error && <p className={styles.empty}>Loading findings…</p>}
          {findings && visible.length === 0 && <p className={styles.empty}>{rows.length === 0 ? 'Nothing reported yet.' : 'No findings match these filters.'}</p>}
          {visible.length > 0 && (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead><tr><th>Finding</th><th>Source</th><th>Severity</th><th>Raised</th><th>CAPA owner</th><th>Due</th><th>Status</th></tr></thead>
                <tbody>
                  {visible.map((finding) => {
                    const chip = statusChip(finding);
                    const done = finding.capa?.actions.filter((action) => action.completedAt).length ?? 0;
                    return (
                      <tr key={finding.id}>
                        <td>
                          <span className={styles.reference}>{finding.reference}{finding.capa ? ` · ${finding.capa.reference}` : ''}</span>
                          <Link className={styles.rowLink} href={`/capa/${finding.id}`}>{finding.title}</Link>
                          {finding.externalParty && <div className={`${styles.muted} ${styles.small}`}>{finding.externalParty}</div>}
                        </td>
                        <td>{SOURCE_LABEL[finding.source]}{finding.audit ? <div className={`${styles.muted} ${styles.small}`}>{finding.audit.reference}</div> : null}</td>
                        <td><span className={`${styles.chip} ${finding.severity === 'MAJOR' ? styles.bad : finding.severity === 'MINOR' ? styles.warn : ''}`}>{SEVERITY_LABEL[finding.severity]}</span></td>
                        <td>{formatDate(finding.raisedAt)}<div className={`${styles.muted} ${styles.small}`}>{finding.raisedBy.name}</div></td>
                        <td>{finding.capa ? <>{finding.capa.owner.name}<div className={`${styles.muted} ${styles.small}`}>{done}/{finding.capa.actions.length} actions done</div></> : '—'}</td>
                        <td>{finding.capa ? formatDate(finding.capa.dueDate) : '—'}</td>
                        <td><span className={`${styles.chip} ${chip.className}`}>{chip.label}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {isQualityLead(user) && stats.noCapa > 0 && (
            <p className={`${styles.hint}`} style={{ marginTop: 14 }}>Open a finding to assign a CAPA owner and verifier, or close it with a justification if no action is needed.</p>
          )}
        </section>
      </div>
    </main>
  );
}

function ReportProblemForm({ onCancel }: { onCancel: () => void }) {
  const router = useRouter();
  const documents = useApiGet<DocumentChoice[]>('/documents');
  const [source, setSource] = useState<Exclude<FindingSource, 'AUDIT'>>('NONCONFORMANCE');
  const [documentId, setDocumentId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const file = form.get('file');
    setSaving(true);
    setError(null);
    try {
      const finding = await qualityRequest<FindingDetail>('/findings', 'POST', {
        source,
        severity: form.get('severity'),
        title: String(form.get('title')).trim(),
        description: String(form.get('description')).trim(),
        evidence: String(form.get('evidence') ?? '').trim() || undefined,
        externalParty: String(form.get('externalParty') ?? '').trim() || undefined,
        productOrProcess: String(form.get('productOrProcess') ?? '').trim() || undefined,
        documentId: documentId || undefined,
      });
      if (file instanceof File && file.size > 0) {
        try {
          await uploadFindingEvidence(finding.id, file);
        } catch (reason) {
          // The finding exists; send them to it so they can retry the attachment there.
          router.push(`/capa/${finding.id}?uploadError=${encodeURIComponent(errorMessage(reason, 'Attachment failed'))}`);
          return;
        }
      }
      router.push(`/capa/${finding.id}`);
    } catch (reason) {
      setError(errorMessage(reason, 'The report could not be saved'));
      setSaving(false);
    }
  }

  const party = source === 'CUSTOMER_COMPLAINT' ? 'Customer' : source === 'SUPPLIER_ISSUE' ? 'Supplier' : null;

  return (
    <form className={`${styles.panel} ${styles.form}`} onSubmit={submit}>
      <h2>Report a problem</h2>
      {error && <div className={`${styles.notice} ${styles.error}`} style={{ margin: 0 }} role="alert">{error}</div>}
      <div className={styles.filters} role="radiogroup" aria-label="What kind of problem?" style={{ marginBottom: 0 }}>
        {REPORTABLE.map((value) => (
          <button key={value} type="button" role="radio" aria-checked={source === value} className={`${styles.filter} ${source === value ? styles.filterActive : ''}`} onClick={() => setSource(value)}>
            {SOURCE_LABEL[value]}
          </button>
        ))}
      </div>
      <p className={styles.hint}>
        {source === 'NONCONFORMANCE' && 'Product, process, or system not meeting a requirement — for example a failed inspection, an uncalibrated gauge, or a procedure not followed.'}
        {source === 'CUSTOMER_COMPLAINT' && 'A complaint or return from a customer about product or service.'}
        {source === 'SUPPLIER_ISSUE' && 'A problem with purchased product or service — wrong material, missing certificates, late delivery.'}
        {' '}Audit findings are raised from the audit itself.
      </p>
      <div className={styles.grid2}>
        {party && <label><span>{party}</span><input name="externalParty" required maxLength={SHORT_TEXT} placeholder={`${party} name`} /></label>}
        <label><span>Product, part, or process</span><input name="productOrProcess" maxLength={SHORT_TEXT} placeholder="e.g. 2-7/8&quot; EUE coupling, batch 445" /></label>
        <label>
          <span>Severity</span>
          <select name="severity" defaultValue="MINOR">
            {(Object.keys(SEVERITY_LABEL) as FindingSeverity[]).map((value) => <option key={value} value={value}>{SEVERITY_LABEL[value]}</option>)}
          </select>
        </label>
      </div>
      <label><span>Title</span><input name="title" required maxLength={SHORT_TEXT} placeholder="One line describing the problem" /></label>
      <label><span>What happened?</span><textarea name="description" rows={4} required maxLength={LONG_TEXT} placeholder="What was found, where, when, and which requirement was not met" /></label>
      <label><span>Evidence</span><textarea name="evidence" rows={2} maxLength={LONG_TEXT} placeholder="Inspection report numbers, quantities affected, photos attached below" /></label>
      <SearchSelect
        name="documentId"
        label="Related document (optional)"
        options={documents.state === 'ready' ? documents.data.map(documentOption) : []}
        loading={documents.state === 'loading'}
        placeholder="Search controlled documents"
        onChange={(option) => setDocumentId(option?.value ?? null)}
      />
      <label><span>Attachment (optional)</span><input type="file" name="file" accept="application/pdf,image/jpeg,image/png" /></label>
      <p className={styles.hint}>PDF, JPEG, or PNG up to 10 MB. More files can be added on the finding page.</p>
      <div className={styles.actions}>
        <button type="button" className={styles.secondaryButton} onClick={onCancel}>Cancel</button>
        <button type="submit" className={styles.primaryButton} disabled={saving}>{saving ? 'Saving…' : 'Submit report'}</button>
      </div>
    </form>
  );
}
