'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useEffect, useState } from 'react';
import styles from '../../quality/quality.module.css';
import { DirectoryPerson, apiGet, useApiGet } from '../../lib/api';
import { useCurrentUser, useQueryParam } from '../../lib/session';
import { SearchSelect } from '../../components/search-select';
import { AUDIT_TYPE_LABEL, AuditDetail, AuditType, LONG_TEXT, SHORT_TEXT, errorMessage, isQualityLead, qualityRequest, todayPlus } from '../../quality/quality-client';

interface ChecklistDraft { key: number; clause: string; requirement: string }

/** A starting checklist for an ISO 9001 process audit; the auditor edits it to suit. */
const ISO_9001_STARTER: Array<[string, string]> = [
  ['4.4', 'Process inputs, outputs, owners, and performance indicators are defined'],
  ['5.3', 'Roles, responsibilities, and authorities for the process are assigned and understood'],
  ['6.1', 'Risks and opportunities for the process are identified and actions planned'],
  ['7.2', 'People doing the work are competent, with training records kept'],
  ['7.5', 'Current documents are available at the point of use; obsolete ones are withdrawn'],
  ['8.4', 'External providers are evaluated and purchased product is verified'],
  ['8.5', 'Work is carried out under controlled conditions as planned'],
  ['8.7', 'Nonconforming outputs are identified and controlled'],
  ['9.1', 'Process performance is monitored, measured, and analysed'],
  ['10.2', 'Nonconformities are corrected and corrective actions taken'],
];

let nextKey = 1;
const draft = (clause = '', requirement = ''): ChecklistDraft => ({ key: nextKey++, clause, requirement });

export default function PlanAuditPage() {
  const router = useRouter();
  const user = useCurrentUser();
  const editId = useQueryParam('edit');
  const people = useApiGet<DirectoryPerson[]>('/directory/people');
  const [existing, setExisting] = useState<AuditDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [type, setType] = useState<AuditType>('INTERNAL');
  const [leadAuditorId, setLeadAuditorId] = useState<string | null>(null);
  const [team, setTeam] = useState<string[]>([]);
  const [checklist, setChecklist] = useState<ChecklistDraft[]>([draft()]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // When editing, load the audit and fill the form from it.
  useEffect(() => {
    if (!editId) return;
    apiGet<AuditDetail>(`/audits/${editId}`)
      .then((audit) => {
        setExisting(audit);
        setType(audit.type);
        setLeadAuditorId(audit.leadAuditorId);
        setTeam(audit.team.map((member) => member.user.id));
        setChecklist(audit.checklist.map((item) => draft(item.clause ?? '', item.requirement)));
      })
      .catch((reason) => setLoadError(errorMessage(reason, 'Audit could not be loaded')));
  }, [editId]);

  const available = people.state === 'ready' ? people.data.filter((person) => person.status !== 'SUSPENDED') : [];
  const personOptions = available.map((person) => ({ value: person.id, label: person.name, description: [person.designation, person.email].filter(Boolean).join(' · ') }));

  function updateItem(key: number, field: 'clause' | 'requirement', value: string) {
    setChecklist((items) => items.map((item) => (item.key === key ? { ...item, [field]: value } : item)));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const form = new FormData(event.currentTarget);
    if (!leadAuditorId) {
      setError('Choose the lead auditor.');
      return;
    }
    const items = checklist.filter((item) => item.requirement.trim());
    if (team.length > 20) {
      setError('An audit team can have at most 20 auditors besides the lead.');
      return;
    }
    if (items.length > 200) {
      setError('A checklist can have at most 200 questions.');
      return;
    }
    if (!items.length) {
      setError('Add at least one checklist question.');
      return;
    }
    const body = {
      title: String(form.get('title') ?? '').trim(),
      type,
      scope: String(form.get('scope') ?? '').trim(),
      criteria: String(form.get('criteria') ?? '').trim() || undefined,
      auditee: String(form.get('auditee') ?? '').trim(),
      plannedStart: String(form.get('plannedStart')),
      plannedEnd: String(form.get('plannedEnd') ?? '') || undefined,
      leadAuditorId,
      teamMemberIds: team.filter((id) => id !== leadAuditorId),
      checklist: items.map((item) => ({ clause: item.clause.trim() || undefined, requirement: item.requirement.trim() })),
    };
    setSaving(true);
    try {
      const saved = editId
        ? await qualityRequest<AuditDetail>(`/audits/${editId}`, 'PUT', body)
        : await qualityRequest<AuditDetail>('/audits', 'POST', body);
      router.push(`/audits/${saved.id}`);
    } catch (reason) {
      setError(errorMessage(reason, 'The audit could not be saved'));
      setSaving(false);
    }
  }

  if (user && !isQualityLead(user)) {
    return (
      <main className={styles.page}>
        <div className={`${styles.notice} ${styles.error}`}>Only a Tenant Admin or the Management Representative can plan audits.</div>
      </main>
    );
  }

  // Wait for the audit before rendering, so the uncontrolled fields get its values.
  const ready = !editId || existing;

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Quality · Audits</p>
          <h1>{editId ? `Edit ${existing?.reference ?? 'audit'}` : 'Plan an audit'}</h1>
          <p className={styles.lede}>Set the scope, criteria, and dates, choose the audit team, and prepare the checklist the auditors will work through.</p>
        </div>
        <div className={styles.headerActions}>
          <Link className={styles.secondaryButton} href={editId ? `/audits/${editId}` : '/audits'}>Cancel</Link>
        </div>
      </header>

      {loadError && <div className={`${styles.notice} ${styles.error}`}>{loadError}</div>}
      {error && <div className={`${styles.notice} ${styles.error}`} role="alert">{error}</div>}

      {ready && (
        <form className={`${styles.body}`} onSubmit={submit}>
          <section className={`${styles.panel} ${styles.form}`}>
            <h2>Audit plan</h2>
            <label>
              <span>Title</span>
              <input name="title" required maxLength={SHORT_TEXT} defaultValue={existing?.title} placeholder="e.g. Purchasing process audit" />
            </label>
            <div className={styles.grid2}>
              <label>
                <span>Audit type</span>
                <select value={type} onChange={(event) => setType(event.target.value as AuditType)}>
                  {(Object.keys(AUDIT_TYPE_LABEL) as AuditType[]).map((value) => <option key={value} value={value}>{AUDIT_TYPE_LABEL[value]}</option>)}
                </select>
              </label>
              <label>
                <span>{type === 'SUPPLIER' ? 'Supplier audited' : type === 'CUSTOMER' ? 'Customer (auditing us)' : 'Department or process audited'}</span>
                <input name="auditee" required maxLength={SHORT_TEXT} defaultValue={existing?.auditee} placeholder={type === 'SUPPLIER' ? 'e.g. SteelCo Ltd' : 'e.g. Purchasing'} />
              </label>
            </div>
            <label>
              <span>Scope</span>
              <textarea name="scope" rows={2} required maxLength={LONG_TEXT} defaultValue={existing?.scope} placeholder="Activities, sites, and period covered" />
            </label>
            <label>
              <span>Audit criteria</span>
              <input name="criteria" maxLength={LONG_TEXT} defaultValue={existing?.criteria ?? ''} placeholder="e.g. ISO 9001:2015 clauses 8.4 and 8.6; API Q1 5.6; QSP-PR-001" />
            </label>
            <div className={styles.grid2}>
              <label>
                <span>Planned start</span>
                <input type="date" name="plannedStart" required defaultValue={existing?.plannedStart.slice(0, 10) ?? todayPlus(14)} />
              </label>
              <label>
                <span>Planned end (optional)</span>
                <input type="date" name="plannedEnd" defaultValue={existing?.plannedEnd?.slice(0, 10) ?? ''} />
              </label>
            </div>
          </section>

          <section className={`${styles.panel} ${styles.form}`}>
            <h2>Audit team</h2>
            <SearchSelect
              name="leadAuditorId"
              label="Lead auditor"
              options={personOptions}
              loading={people.state === 'loading'}
              defaultValue={leadAuditorId}
              required
              placeholder="Search people"
              onChange={(option) => setLeadAuditorId(option?.value ?? null)}
            />
            <fieldset className={styles.field} style={{ border: 0 }}>
              <span>Other auditors (optional)</span>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 6 }}>
                {available.filter((person) => person.id !== leadAuditorId).map((person) => (
                  <label key={person.id} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <input
                      type="checkbox"
                      style={{ width: 'auto' }}
                      checked={team.includes(person.id)}
                      onChange={(event) => setTeam((ids) => (event.target.checked ? [...ids, person.id] : ids.filter((id) => id !== person.id)))}
                    />
                    <span style={{ textTransform: 'none', letterSpacing: 0, fontSize: '0.88rem', fontWeight: 400, color: '#15252b' }}>
                      {person.name}{person.designation ? <span className={styles.muted}> · {person.designation}</span> : null}
                    </span>
                  </label>
                ))}
              </div>
              <span className={styles.hint} style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 400 }}>
                Auditors should not audit their own work. Everyone on the team is notified and can record checklist results and raise findings.
              </span>
            </fieldset>
          </section>

          <section className={`${styles.panel} ${styles.form}`}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
              <h2>Checklist</h2>
              <button
                type="button"
                className={styles.linkButton}
                onClick={() => setChecklist((items) => [...items.filter((item) => item.requirement.trim()), ...ISO_9001_STARTER.map(([clause, requirement]) => draft(clause, requirement))])}
              >
                Add ISO 9001 starter questions
              </button>
            </div>
            <p className={styles.hint}>Each question gets a result during the audit: conforms, nonconformity, observation, or not applicable.</p>
            <div className={styles.checklistEditor}>
              {checklist.map((item, index) => (
                <div className={styles.checklistRow} key={item.key}>
                  <input className={styles.input} aria-label={`Clause for question ${index + 1}`} placeholder="Clause" maxLength={SHORT_TEXT} value={item.clause} onChange={(event) => updateItem(item.key, 'clause', event.target.value)} />
                  <input className={styles.input} aria-label={`Question ${index + 1}`} placeholder="What will the auditor check?" maxLength={LONG_TEXT} value={item.requirement} onChange={(event) => updateItem(item.key, 'requirement', event.target.value)} />
                  <button type="button" className={styles.secondaryButton} aria-label={`Remove question ${index + 1}`} onClick={() => setChecklist((items) => (items.length > 1 ? items.filter((entry) => entry.key !== item.key) : [draft()]))}>Remove</button>
                </div>
              ))}
            </div>
            <div>
              <button type="button" className={styles.secondaryButton} onClick={() => setChecklist((items) => [...items, draft()])}>Add question</button>
            </div>
          </section>

          <div className={styles.actions}>
            <button type="submit" className={styles.primaryButton} disabled={saving}>{saving ? 'Saving…' : editId ? 'Save changes' : 'Plan audit'}</button>
          </div>
        </form>
      )}
    </main>
  );
}
