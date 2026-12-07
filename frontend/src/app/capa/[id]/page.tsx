'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import styles from '../../quality/quality.module.css';
import { DirectoryPerson, apiGet, useApiGet } from '../../lib/api';
import { useQueryParam } from '../../lib/session';
import { SearchSelect } from '../../components/search-select';
import {
  ACTION_TYPE_LABEL,
  CAPA_STATUS_LABEL,
  CapaActionType,
  FINDING_STATUS_LABEL,
  FindingDetail,
  SEVERITY_LABEL,
  SOURCE_LABEL,
  downloadFile,
  errorMessage,
  formatDate,
  isOverdue,
  qualityRequest,
  LONG_TEXT,
  todayPlus,
  uploadFindingEvidence,
} from '../../quality/quality-client';

const ROOT_CAUSE_METHODS = ['5 Whys', 'Fishbone (Ishikawa)', 'Fault tree analysis', '8D', 'Other'];

/** Where the finding is in its life: reported → CAPA assigned → actions → verification → closed. */
function stage(finding: FindingDetail) {
  if (finding.status === 'CLOSED') return 4;
  if (!finding.capa) return 0;
  if (finding.capa.status === 'PENDING_VERIFICATION') return 3;
  return finding.capa.actions.length ? 2 : 1;
}

export default function FindingPage() {
  const { id } = useParams<{ id: string }>();
  const uploadError = useQueryParam('uploadError');
  const people = useApiGet<DirectoryPerson[]>('/directory/people');
  const [finding, setFinding] = useState<FindingDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionNotice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const notice = actionNotice ?? (uploadError ? { text: `The report was saved, but the attachment failed: ${uploadError}`, error: true } : null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    apiGet<FindingDetail>(`/findings/${id}`).then(setFinding).catch((reason) => setLoadError(errorMessage(reason, 'Finding could not be loaded')));
  }, [id]);
  useEffect(load, [load]);

  if (loadError) return <main className={styles.page}><div className={`${styles.notice} ${styles.error}`}>{loadError}</div></main>;
  if (!finding) return <main className={styles.page}><p className={styles.empty}>Loading…</p></main>;

  const capa = finding.capa;
  const can = finding.permissions;
  const personOptions = (people.state === 'ready' ? people.data : [])
    .filter((person) => person.status !== 'SUSPENDED')
    .map((person) => ({ value: person.id, label: person.name, description: [person.designation, person.email].filter(Boolean).join(' · ') }));

  /** Runs a request that returns the updated finding; returns whether it worked. */
  async function act(path: string, method: 'POST' | 'PUT', body: unknown, success: string) {
    setBusy(true);
    setNotice(null);
    try {
      setFinding(await qualityRequest<FindingDetail>(path, method, body));
      setNotice({ text: success });
      return true;
    } catch (reason) {
      setNotice({ text: errorMessage(reason, 'That did not work'), error: true });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const file = new FormData(formElement).get('file');
    if (!(file instanceof File) || file.size === 0) return;
    setBusy(true);
    try {
      await uploadFindingEvidence(finding!.id, file);
      formElement.reset();
      setNotice({ text: `${file.name} attached.` });
      load();
    } catch (reason) {
      setNotice({ text: errorMessage(reason, 'Upload failed'), error: true });
    } finally {
      setBusy(false);
    }
  }

  const current = stage(finding);
  const steps = ['Reported', 'CAPA assigned', 'Actions', 'Verification', 'Closed'];
  const missing = capa ? [
    !capa.containment?.trim() && 'containment',
    !capa.rootCause?.trim() && 'root cause',
    !capa.actions.some((action) => action.type === 'CORRECTIVE') && 'a corrective action',
    capa.actions.some((action) => !action.completedAt) && 'completion of every action',
  ].filter(Boolean) as string[] : [];

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>{finding.reference}{capa ? ` · ${capa.reference}` : ''} · {SOURCE_LABEL[finding.source]}</p>
          <h1>{finding.title}</h1>
          <p className={styles.lede}>
            <span className={`${styles.chip} ${finding.severity === 'MAJOR' ? styles.bad : finding.severity === 'MINOR' ? styles.warn : ''}`}>{SEVERITY_LABEL[finding.severity]}</span>{' '}
            Raised by {finding.raisedBy.name} on {formatDate(finding.raisedAt)} · {FINDING_STATUS_LABEL[finding.status]}
          </p>
        </div>
        <div className={styles.headerActions}>
          <Link className={styles.secondaryButton} href="/capa">All findings</Link>
          {finding.audit && <Link className={styles.secondaryButton} href={`/audits/${finding.audit.id}`}>Audit {finding.audit.reference}</Link>}
        </div>
      </header>

      {notice && <div className={`${styles.notice} ${notice.error ? styles.error : ''}`} role={notice.error ? 'alert' : 'status'}>{notice.text}</div>}

      <div className={styles.body}>
        {!(finding.status === 'CLOSED' && !capa) && (
          <ol className={styles.steps} aria-label="Progress">
            {steps.map((label, index) => (
              <li key={label} className={index < current ? styles.stepDone : index === current ? styles.stepCurrent : ''} aria-current={index === current ? 'step' : undefined}>{index + 1}. {label}</li>
            ))}
          </ol>
        )}

        <div className={styles.columns}>
          <div className={styles.body}>
            {/* ---- The problem ---- */}
            <section className={styles.panel}>
              <h2>The problem</h2>
              <p className={styles.prose}>{finding.description}</p>
              {finding.evidence && <div className={styles.section}><span className={styles.label}>Evidence</span><p className={styles.prose}>{finding.evidence}</p></div>}
              <dl className={`${styles.facts} ${styles.section}`}>
                {finding.externalParty && <div><dt>{finding.source === 'SUPPLIER_ISSUE' ? 'Supplier' : 'Customer'}</dt><dd>{finding.externalParty}</dd></div>}
                {finding.productOrProcess && <div><dt>Product / process</dt><dd>{finding.productOrProcess}</dd></div>}
                {finding.checklistItem && <div><dt>Audit requirement</dt><dd>{finding.checklistItem.clause ? `${finding.checklistItem.clause} — ` : ''}{finding.checklistItem.requirement}</dd></div>}
                {finding.document && <div><dt>Related document</dt><dd><Link className={styles.rowLink} href={`/documents/${finding.document.id}`}>{finding.document.controlNumber}</Link> {finding.document.title}</dd></div>}
              </dl>
            </section>

            {/* ---- Closed without CAPA ---- */}
            {finding.status === 'CLOSED' && !capa && (
              <div className={styles.callout}>
                <strong>Closed without a CAPA on {formatDate(finding.closedAt)}</strong>
                <p className={styles.prose}>{finding.closureNote}</p>
              </div>
            )}

            {/* ---- Decide: open a CAPA or close ---- */}
            {!capa && finding.status !== 'CLOSED' && (
              can.openCapa ? (
                <OpenCapaForm options={personOptions} loading={people.state === 'loading'} busy={busy}
                  onOpen={(body) => act(`/findings/${finding.id}/capa`, 'POST', body, 'CAPA opened. The owner has been notified.')}
                  onClose={(note) => act(`/findings/${finding.id}/close`, 'POST', { note }, 'Finding closed without a CAPA.')}
                />
              ) : (
                <div className={styles.callout}><span>Waiting for a quality lead (Tenant Admin or Management Representative) to assign a CAPA or close this finding.</span></div>
              )
            )}

            {/* ---- CAPA ---- */}
            {capa && (
              <>
                {capa.status === 'OPEN' && capa.effectivenessNote && (
                  <div className={`${styles.callout} ${styles.calloutWarn}`}>
                    <strong>Returned by {capa.verifier.name}: actions not yet effective</strong>
                    <p className={styles.prose}>{capa.effectivenessNote}</p>
                  </div>
                )}

                <CapaAnalysis key={`${capa.id}-${capa.containment}-${capa.rootCause}-${capa.rootCauseMethod}`} finding={finding} busy={busy}
                  onSave={(body) => act(`/capas/${capa.id}`, 'PUT', body, 'Saved.')}
                />

                <section className={styles.panel}>
                  <h2>Actions</h2>
                  {capa.actions.length === 0 && <p className={styles.muted}>No actions yet. Add the immediate correction and the corrective action that removes the root cause.</p>}
                  <ul className={styles.list}>
                    {capa.actions.map((action) => (
                      <li key={action.id} className={styles.actionItem}>
                        <div>
                          <span className={`${styles.chip} ${action.type === 'CORRECTIVE' ? styles.info : ''}`}>{ACTION_TYPE_LABEL[action.type]}</span>{' '}
                          <strong>{action.description}</strong>
                          <div className={`${styles.muted} ${styles.small}`}>
                            {action.owner.name} · due {formatDate(action.dueDate)}
                            {action.completedAt ? ` · done ${formatDate(action.completedAt)}` : isOverdue(action.dueDate) ? ' · overdue' : ''}
                          </div>
                          {action.completionNote && <div className={styles.small}>{action.completionNote}</div>}
                        </div>
                        {action.completedAt ? (
                          <span className={`${styles.chip} ${styles.good}`}>Done</span>
                        ) : can.completeActionIds.includes(action.id) ? (
                          <CompleteAction busy={busy} onComplete={(note) => act(`/capas/${capa.id}/actions/${action.id}/complete`, 'POST', { note: note || undefined }, 'Action marked complete.')} />
                        ) : (
                          <span className={`${styles.chip} ${isOverdue(action.dueDate) ? styles.bad : styles.warn}`}>{isOverdue(action.dueDate) ? 'Overdue' : 'Open'}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                  {can.editCapa && (
                    <AddActionForm options={personOptions} defaultDue={capa.dueDate.slice(0, 10)} busy={busy}
                      onAdd={(body) => act(`/capas/${capa.id}/actions`, 'POST', body, 'Action added and its owner notified.')}
                    />
                  )}
                </section>

                {can.editCapa && (
                  <section className={styles.panel}>
                    <h2>Submit for verification</h2>
                    {missing.length > 0
                      ? <p className={styles.muted}>Still needed: {missing.join(', ')}.</p>
                      : <p className={styles.muted}>Everything is recorded. {capa.verifier.name} will check that the actions worked.</p>}
                    <div className={styles.actions} style={{ marginTop: 12 }}>
                      <button type="button" className={styles.primaryButton} disabled={busy || missing.length > 0}
                        onClick={() => act(`/capas/${capa.id}/submit`, 'POST', {}, `Sent to ${capa.verifier.name} for verification.`)}>
                        Submit for verification
                      </button>
                    </div>
                  </section>
                )}

                {capa.status === 'PENDING_VERIFICATION' && (
                  can.verify ? (
                    <VerifyForm busy={busy} onVerify={(effective, note) => act(`/capas/${capa.id}/verify`, 'POST', { effective, note: note || undefined },
                      effective ? 'CAPA closed as effective. The finding is closed.' : 'Returned to the CAPA owner.')} />
                  ) : (
                    <div className={styles.callout}><span>Submitted {formatDate(capa.submittedAt)}. Waiting for {capa.verifier.name} to verify effectiveness.</span></div>
                  )
                )}

                {capa.status === 'CLOSED' && (
                  <div className={styles.callout}>
                    <strong>Verified effective by {capa.verifier.name} on {formatDate(capa.verifiedAt)}</strong>
                    {capa.effectivenessNote && <p className={styles.prose}>{capa.effectivenessNote}</p>}
                  </div>
                )}
              </>
            )}
          </div>

          {/* ---- Side column ---- */}
          <aside className={styles.body}>
            {capa && (
              <section className={styles.panel}>
                <h3>{capa.reference}</h3>
                <dl className={styles.facts} style={{ gridTemplateColumns: '1fr' }}>
                  <div><dt>Status</dt><dd>{CAPA_STATUS_LABEL[capa.status]}</dd></div>
                  <div><dt>Owner</dt><dd>{capa.owner.name}</dd></div>
                  <div><dt>Verifier</dt><dd>{capa.verifier.name}</dd></div>
                  <div><dt>Due</dt><dd>{formatDate(capa.dueDate)}{capa.status === 'OPEN' && isOverdue(capa.dueDate) && <> <span className={`${styles.chip} ${styles.bad}`}>Overdue</span></>}</dd></div>
                  <div><dt>Opened</dt><dd>{formatDate(capa.openedAt)} by {capa.openedBy.name}</dd></div>
                </dl>
                {can.changeDueDate && (
                  <form className={`${styles.form} ${styles.section}`} onSubmit={(event) => {
                    event.preventDefault();
                    act(`/capas/${capa.id}`, 'PUT', { dueDate: new FormData(event.currentTarget).get('dueDate') }, 'Due date changed.');
                  }}>
                    <label><span>Change due date</span><input type="date" name="dueDate" required min={todayPlus(0)} defaultValue={capa.dueDate.slice(0, 10)} /></label>
                    <button type="submit" className={styles.secondaryButton} disabled={busy}>Save due date</button>
                  </form>
                )}
                {can.reassign && (
                  <ReassignForm key={`${capa.ownerId}-${capa.verifierId}`} options={personOptions} ownerId={capa.ownerId} verifierId={capa.verifierId} busy={busy}
                    onSave={(body) => act(`/capas/${capa.id}/assignees`, 'PUT', body, 'CAPA reassigned. The new person has been notified.')} />
                )}
              </section>
            )}

            <section className={styles.panel}>
              <h3>Attachments</h3>
              {finding.files.length === 0 ? <p className={`${styles.muted} ${styles.small}`}>None yet.</p> : (
                <ul className={styles.list}>
                  {finding.files.map((file) => (
                    <li key={file.id}>
                      <button type="button" className={styles.linkButton} onClick={() => downloadFile(file.id, file.originalName).catch((reason) => setNotice({ text: errorMessage(reason, 'Download failed'), error: true }))}>{file.originalName}</button>
                      <span className={`${styles.muted} ${styles.small}`}>{Math.max(1, Math.round(file.sizeBytes / 1024))} KB · {formatDate(file.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {finding.status !== 'CLOSED' && (
                <form className={`${styles.form} ${styles.section}`} onSubmit={upload}>
                  <label><span>Add a file</span><input type="file" name="file" required accept="application/pdf,image/jpeg,image/png" /></label>
                  <button type="submit" className={styles.secondaryButton} disabled={busy}>Upload</button>
                </form>
              )}
            </section>
          </aside>
        </div>
      </div>
    </main>
  );
}

type Option = { value: string; label: string; description?: string };

function OpenCapaForm({ options, loading, busy, onOpen, onClose }: {
  options: Option[]; loading: boolean; busy: boolean;
  onOpen: (body: { ownerId: string; verifierId: string; dueDate: string }) => Promise<boolean>;
  onClose: (note: string) => Promise<boolean>;
}) {
  const [ownerId, setOwnerId] = useState<string | null>(null);
  const [verifierId, setVerifierId] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (closing) {
    return (
      <form className={`${styles.panel} ${styles.form}`} onSubmit={(event) => {
        event.preventDefault();
        onClose(String(new FormData(event.currentTarget).get('note')).trim());
      }}>
        <h2>Close without a CAPA</h2>
        <p className={styles.muted}>Use this when no corrective action is justified, for example an observation already addressed or a complaint found to be invalid. The reason is kept on record.</p>
        <label><span>Justification</span><textarea name="note" rows={3} required maxLength={LONG_TEXT} /></label>
        <div className={styles.actions}>
          <button type="button" className={styles.secondaryButton} onClick={() => setClosing(false)}>Back</button>
          <button type="submit" className={styles.dangerButton} disabled={busy}>Close finding</button>
        </div>
      </form>
    );
  }

  return (
    <form className={`${styles.panel} ${styles.form}`} onSubmit={(event) => {
      event.preventDefault();
      if (!ownerId || !verifierId) { setError('Choose both a CAPA owner and a verifier.'); return; }
      if (ownerId === verifierId) { setError('The verifier must be someone other than the CAPA owner.'); return; }
      setError(null);
      onOpen({ ownerId, verifierId, dueDate: String(new FormData(event.currentTarget).get('dueDate')) });
    }}>
      <h2>Open a CAPA</h2>
      <p className={styles.muted}>The owner investigates the root cause and carries out the actions. The verifier — ideally someone independent of the work — confirms the actions were effective before the CAPA closes.</p>
      {error && <p className={styles.small} style={{ color: '#a84b4b' }} role="alert">{error}</p>}
      <div className={styles.grid2}>
        <SearchSelect name="ownerId" label="CAPA owner" options={options} loading={loading} required placeholder="Search people" onChange={(option) => setOwnerId(option?.value ?? null)} />
        <SearchSelect name="verifierId" label="Verifier" options={options} loading={loading} required placeholder="Search people" onChange={(option) => setVerifierId(option?.value ?? null)} />
      </div>
      <label><span>Due date</span><input type="date" name="dueDate" required min={todayPlus(0)} defaultValue={todayPlus(30)} /></label>
      <div className={styles.actions}>
        <button type="button" className={styles.secondaryButton} onClick={() => setClosing(true)}>No action needed…</button>
        <button type="submit" className={styles.primaryButton} disabled={busy}>Open CAPA</button>
      </div>
    </form>
  );
}

function CapaAnalysis({ finding, busy, onSave }: {
  finding: FindingDetail; busy: boolean;
  onSave: (body: { containment: string; rootCauseMethod: string; rootCause: string }) => Promise<boolean>;
}) {
  const capa = finding.capa!;
  if (!finding.permissions.editCapa) {
    return (
      <section className={styles.panel}>
        <h2>Investigation</h2>
        <div className={styles.field}><span>Containment</span><p className={styles.prose}>{capa.containment || <em className={styles.muted}>Not recorded yet</em>}</p></div>
        <div className={`${styles.field} ${styles.section}`}><span>Root cause{capa.rootCauseMethod ? ` · ${capa.rootCauseMethod}` : ''}</span><p className={styles.prose}>{capa.rootCause || <em className={styles.muted}>Not recorded yet</em>}</p></div>
      </section>
    );
  }
  return (
    <form className={`${styles.panel} ${styles.form}`} onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      onSave({
        containment: String(form.get('containment') ?? ''),
        rootCauseMethod: String(form.get('rootCauseMethod') ?? ''),
        rootCause: String(form.get('rootCause') ?? ''),
      });
    }}>
      <h2>Investigation</h2>
      <label><span>Containment</span><textarea name="containment" rows={3} maxLength={LONG_TEXT} defaultValue={capa.containment ?? ''} placeholder="What was done straight away to stop the problem spreading — quarantine, sorting, customer notification" /></label>
      <label>
        <span>Root cause method</span>
        <select name="rootCauseMethod" defaultValue={capa.rootCauseMethod ?? ''}>
          <option value="">— Choose —</option>
          {ROOT_CAUSE_METHODS.map((method) => <option key={method} value={method}>{method}</option>)}
        </select>
      </label>
      <label><span>Root cause</span><textarea name="rootCause" rows={4} maxLength={LONG_TEXT} defaultValue={capa.rootCause ?? ''} placeholder="Why it happened — the underlying cause the corrective action must remove" /></label>
      <div className={styles.actions}><button type="submit" className={styles.secondaryButton} disabled={busy}>Save investigation</button></div>
    </form>
  );
}

function AddActionForm({ options, defaultDue, busy, onAdd }: {
  options: Option[]; defaultDue: string; busy: boolean;
  onAdd: (body: { type: CapaActionType; description: string; ownerId: string; dueDate: string }) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [ownerId, setOwnerId] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);
  if (!open) return <div style={{ marginTop: 12 }}><button type="button" className={styles.secondaryButton} onClick={() => setOpen(true)}>Add action</button></div>;
  return (
    <form key={formKey} className={`${styles.form} ${styles.section}`} onSubmit={async (event) => {
      event.preventDefault();
      if (!ownerId) return;
      const form = new FormData(event.currentTarget);
      const ok = await onAdd({
        type: form.get('type') as CapaActionType,
        description: String(form.get('description')).trim(),
        ownerId,
        dueDate: String(form.get('dueDate')),
      });
      if (ok) { setOpen(false); setOwnerId(null); setFormKey((key) => key + 1); }
    }}>
      <div className={styles.grid2}>
        <label>
          <span>Type</span>
          <select name="type" defaultValue="CORRECTIVE">
            {(Object.keys(ACTION_TYPE_LABEL) as CapaActionType[]).map((value) => <option key={value} value={value}>{ACTION_TYPE_LABEL[value]}</option>)}
          </select>
        </label>
        <label><span>Due date</span><input type="date" name="dueDate" required min={todayPlus(0)} defaultValue={defaultDue < todayPlus(0) ? todayPlus(0) : defaultDue} /></label>
      </div>
      <label><span>What will be done</span><textarea name="description" rows={2} required maxLength={LONG_TEXT} /></label>
      <SearchSelect name="ownerId" label="Action owner" options={options} required placeholder="Search people" onChange={(option) => setOwnerId(option?.value ?? null)} />
      <p className={styles.hint}>Correction fixes this occurrence; corrective action removes the root cause so it does not recur; preventive action stops it happening elsewhere.</p>
      <div className={styles.actions}>
        <button type="button" className={styles.secondaryButton} onClick={() => setOpen(false)}>Cancel</button>
        <button type="submit" className={styles.primaryButton} disabled={busy || !ownerId}>Add action</button>
      </div>
    </form>
  );
}

function VerifyForm({ busy, onVerify }: { busy: boolean; onVerify: (effective: boolean, note: string) => Promise<boolean> }) {
  const [note, setNote] = useState('');
  return (
    <section className={`${styles.panel} ${styles.form}`}>
      <h2>Verify effectiveness</h2>
      <p className={styles.muted}>Check objective evidence that the problem has not recurred and the root cause is removed — records, samples, a follow-up audit.</p>
      <label><span>Verification note</span><textarea rows={3} maxLength={LONG_TEXT} value={note} onChange={(event) => setNote(event.target.value)} placeholder="What you checked, and what you found (required if not effective)" /></label>
      <div className={styles.actions}>
        <button type="button" className={styles.dangerButton} disabled={busy || !note.trim()} onClick={() => onVerify(false, note)}>Not effective — return</button>
        <button type="button" className={styles.primaryButton} disabled={busy} onClick={() => onVerify(true, note)}>Effective — close CAPA</button>
      </div>
    </section>
  );
}

function CompleteAction({ busy, onComplete }: { busy: boolean; onComplete: (note: string) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  if (!open) return <button type="button" className={styles.secondaryButton} onClick={() => setOpen(true)}>Mark done</button>;
  return (
    <div style={{ display: 'grid', gap: 6, minWidth: 220 }}>
      <input className={styles.input} maxLength={LONG_TEXT} aria-label="What was done (optional)" placeholder="What was done (optional)" value={note} onChange={(event) => setNote(event.target.value)} />
      <div style={{ display: 'flex', gap: 6, justifyContent: 'end' }}>
        <button type="button" className={styles.secondaryButton} onClick={() => setOpen(false)}>Cancel</button>
        <button type="button" className={styles.primaryButton} disabled={busy} onClick={() => onComplete(note)}>Confirm done</button>
      </div>
    </div>
  );
}

function ReassignForm({ options, ownerId, verifierId, busy, onSave }: {
  options: Option[]; ownerId: string; verifierId: string; busy: boolean;
  onSave: (body: { ownerId?: string; verifierId?: string }) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [owner, setOwner] = useState(ownerId);
  const [verifier, setVerifier] = useState(verifierId);
  if (!open) return <div className={styles.section}><button type="button" className={styles.linkButton} onClick={() => setOpen(true)}>Reassign owner or verifier</button></div>;
  const unchanged = owner === ownerId && verifier === verifierId;
  const same = owner === verifier;
  return (
    <form className={`${styles.form} ${styles.section}`} onSubmit={(event) => {
      event.preventDefault();
      onSave({ ...(owner !== ownerId ? { ownerId: owner } : {}), ...(verifier !== verifierId ? { verifierId: verifier } : {}) });
    }}>
      <SearchSelect name="newOwner" label="Owner" options={options} defaultValue={ownerId} required onChange={(option) => setOwner(option?.value ?? ownerId)} />
      <SearchSelect name="newVerifier" label="Verifier" options={options} defaultValue={verifierId} required onChange={(option) => setVerifier(option?.value ?? verifierId)} />
      {same && <p className={styles.small} style={{ color: '#a84b4b' }} role="alert">The verifier must be someone other than the owner.</p>}
      <div className={styles.actions}>
        <button type="button" className={styles.secondaryButton} onClick={() => setOpen(false)}>Cancel</button>
        <button type="submit" className={styles.primaryButton} disabled={busy || unchanged || same}>Reassign</button>
      </div>
    </form>
  );
}
