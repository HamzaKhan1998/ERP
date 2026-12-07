'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import styles from './approvals.module.css';
import {
  ApprovalAssignment,
  FormApproval,
  fetchApprovalQueue,
  fetchFormApprovals,
  recordApprovalDecision,
  recordFormDecision,
} from './approval-client';
import { roleLabel, useCurrentUser } from '../../lib/session';

type Stage = 'REVIEW' | 'APPROVAL';
type Decision = 'APPROVED' | 'RETURNED_FOR_CORRECTION';

interface QueueItem {
  versionId: string;
  documentId: string;
  stage: Stage;
  title: string;
  number: string;
  company: string;
  revision: string;
  preparedBy: string;
  reviewedBy: string;
  approvedBy: string;
  standard: string;
  clause: string;
  purpose: string;
  procedureSummary: string;
  history: ApprovalAssignment['version']['approvals'];
}

const STAGE_TEXT: Record<Stage, { waiting: string; approve: string; approved: string; explain: string }> = {
  REVIEW: {
    waiting: 'Awaiting your review',
    approve: 'Mark as reviewed',
    approved: 'Review recorded. The document has moved on to the Approved By person.',
    explain: 'You are the Reviewed By person. Signing off sends this version to Approved By for the final decision; returning it sends it back to Prepared By with your comments.',
  },
  APPROVAL: {
    waiting: 'Awaiting your approval',
    approve: 'Approve and sign',
    approved: 'Document approved. Electronic approval evidence is recorded for this version, and it is ready to publish.',
    explain: 'Approval applies to this document version only. Returning it sends it back to Prepared By for correction, and your comments are kept in the audit trail.',
  },
};

function person(user: { name: string; designation: string | null } | undefined, fallback: string) {
  return user ? `${user.name} · ${user.designation ?? fallback}` : 'Unassigned';
}

function toQueueItem(item: ApprovalAssignment): QueueItem {
  const assignments = Object.fromEntries(item.version.assignments.map((assignment) => [assignment.type, assignment.user]));
  const compliance = item.version.complianceRefs[0];
  return {
    versionId: item.version.id,
    documentId: item.version.document.id,
    stage: item.type === 'REVIEWED_BY' ? 'REVIEW' : 'APPROVAL',
    title: item.version.document.title,
    number: item.version.document.controlNumber,
    company: item.version.document.tenant.name,
    revision: item.version.versionLabel,
    preparedBy: person(assignments.PREPARED_BY, 'Process Owner'),
    reviewedBy: person(assignments.REVIEWED_BY, 'Reviewer'),
    approvedBy: person(assignments.APPROVED_BY, 'Approver'),
    standard: compliance?.standard ?? 'Not specified',
    clause: compliance?.clause ?? 'Not specified',
    purpose: item.version.purpose ?? 'No purpose provided.',
    procedureSummary: item.version.procedureContent ?? 'No procedure summary provided.',
    history: item.version.approvals ?? [],
  };
}

function historyLabel(entry: QueueItem['history'][number]) {
  const step = entry.stage === 'REVIEW' ? 'review' : 'approval';
  return entry.decision === 'APPROVED' ? `Signed off at ${step}` : `Returned at ${step}`;
}

/** One form revision waiting for approval: its fields, plus approve / return. */
function FormApprovalCard({ approval, onDecided }: { approval: FormApproval; onDecided: (message: string) => void }) {
  const [comment, setComment] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const template = approval.version.template;

  async function decide(decision: Decision) {
    setWorking(true);
    setError(null);
    try {
      await recordFormDecision(approval.versionId, decision, comment || undefined);
      onDecided(decision === 'APPROVED'
        ? `${template.controlNumber} revision ${approval.version.revisionNumber} approved. Records can now be completed against it.`
        : `${template.controlNumber} returned for correction.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The decision could not be recorded');
      setWorking(false);
    }
  }

  return (
    <article className={styles.formCard}>
      <div className={styles.detailHeader}>
        <div>
          <span className={styles.documentNumber}>{template.controlNumber} · Revision {approval.version.revisionNumber}</span>
          <h3>{template.title}</h3>
          <p>
            Submitted by {approval.submittedBy?.name ?? 'unknown'} · {new Date(approval.submittedAt).toLocaleDateString()}
            {template.document ? ` · For ${template.document.controlNumber} ${template.document.title}` : ''}
          </p>
        </div>
        <span className={styles.statusBadge}>Awaiting your approval</span>
      </div>
      {template.description && <p className={styles.formDescription}>{template.description}</p>}
      <ul className={styles.fieldList}>
        {approval.version.fields.map((field) => (
          <li key={field.id}>
            <strong>{field.label}{field.required ? ' *' : ''}</strong>
            <span>{field.type.toLowerCase()}{Array.isArray(field.optionsJson) ? `: ${field.optionsJson.map(String).join(', ')}` : ''}</span>
          </li>
        ))}
      </ul>
      {error && <p className={styles.inlineError} role="alert">{error}</p>}
      <textarea value={comment} onChange={(event) => setComment(event.target.value)} placeholder="Add an approval note or the corrections needed..." rows={3} aria-label={`Comment on ${template.controlNumber}`} />
      <div className={styles.actions}>
        <button type="button" className={styles.returnButton} disabled={working} onClick={() => decide('RETURNED_FOR_CORRECTION')}>Return for correction</button>
        <button type="button" className={styles.approveButton} disabled={working} onClick={() => decide('APPROVED')}>Approve form</button>
      </div>
    </article>
  );
}

export default function ApprovalsPage() {
  const currentUser = useCurrentUser();
  const [items, setItems] = useState<QueueItem[]>([]);
  const [forms, setForms] = useState<FormApproval[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);

  useEffect(() => {
    Promise.allSettled([fetchApprovalQueue(), fetchFormApprovals()])
      .then(([documents, formRevisions]) => {
        if (documents.status === 'fulfilled') {
          const mapped = documents.value.map(toQueueItem);
          setItems(mapped);
          setSelectedId(mapped[0]?.versionId ?? null);
        } else {
          setNotice(documents.reason instanceof Error ? documents.reason.message : 'Approval queue could not be loaded');
        }
        if (formRevisions.status === 'fulfilled') setForms(formRevisions.value);
      })
      .finally(() => setLoading(false));
  }, []);

  const selected = items.find((item) => item.versionId === selectedId) ?? items[0];
  const reviewCount = items.filter((item) => item.stage === 'REVIEW').length;
  const approvalCount = items.filter((item) => item.stage === 'APPROVAL').length;

  async function decide(decision: Decision) {
    if (!selected) return;
    setWorking(true);
    try {
      await recordApprovalDecision(selected.versionId, decision, comment || undefined);
      const remaining = items.filter((item) => item.versionId !== selected.versionId);
      setItems(remaining);
      setSelectedId(remaining[0]?.versionId ?? null);
      setComment('');
      setNotice(decision === 'APPROVED'
        ? STAGE_TEXT[selected.stage].approved
        : `${selected.number} returned to the Prepared By person for correction.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'The decision could not be recorded');
    } finally {
      setWorking(false);
    }
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Document control · Reviewer and approver workspace</p>
          <h1>Review and approval queue</h1>
          <p className={styles.lede}>
            Documents waiting for your review or final approval, and Level 4 form revisions waiting for your approval.
          </p>
        </div>
        {currentUser && (
          <div className={styles.identity}>
            <span>Signed in as</span>
            <strong>{currentUser.name ?? currentUser.email}</strong>
            <small>{currentUser.name ? `${roleLabel(currentUser)} · ${currentUser.email}` : roleLabel(currentUser)}</small>
          </div>
        )}
      </header>

      {notice && <div className={styles.notice} role="status">{notice}</div>}
      {loading && <div className={styles.notice} role="status">Loading your queue...</div>}

      <section className={styles.summary} aria-label="Queue summary">
        <article><span>Awaiting your review</span><strong>{reviewCount}</strong><small>You are Reviewed By</small></article>
        <article><span>Awaiting your approval</span><strong>{approvalCount}</strong><small>You are Approved By</small></article>
        <article><span>Form revisions</span><strong>{forms.length}</strong><small>Level 4 templates to approve</small></article>
      </section>

      <section className={styles.workspace}>
        <aside className={styles.queue}>
          <div className={styles.queueHeader}>
            <div>
              <p className={styles.sectionLabel}>Assigned to you</p>
              <h2>Documents</h2>
            </div>
            <span className={styles.count}>{items.length}</span>
          </div>
          <div className={styles.documentList}>
            {items.map((item) => (
              <button
                key={item.versionId}
                type="button"
                className={`${styles.documentItem} ${item.versionId === selected?.versionId ? styles.selected : ''}`}
                onClick={() => { setSelectedId(item.versionId); setComment(''); }}
              >
                <span className={styles.documentNumber}>{item.number}</span>
                <strong>{item.title}</strong>
                <span>{item.company} · {item.revision}</span>
                <em className={item.stage === 'REVIEW' ? styles.reviewing : styles.waiting}>{STAGE_TEXT[item.stage].waiting}</em>
              </button>
            ))}
            {!loading && items.length === 0 && <p className={styles.emptyQueue}>Nothing is waiting for your review or approval.</p>}
          </div>
        </aside>

        {selected && (
          <article className={styles.detail}>
            <div className={styles.detailHeader}>
              <div>
                <span className={styles.documentNumber}>{selected.number} · {selected.revision}</span>
                <h2>{selected.title}</h2>
                <p>{selected.company} · <Link href={`/documents/${selected.documentId}`}>Open the full document</Link></p>
              </div>
              <span className={`${styles.statusBadge} ${selected.stage === 'REVIEW' ? styles.reviewBadge : ''}`}>{STAGE_TEXT[selected.stage].waiting}</span>
            </div>

            <div className={styles.peopleGrid}>
              <div><span>Prepared By</span><strong>{selected.preparedBy}</strong></div>
              <div><span>Reviewed By</span><strong>{selected.reviewedBy}</strong></div>
              <div><span>Approved By</span><strong>{selected.approvedBy}</strong></div>
              <div><span>Your step</span><strong>{selected.stage === 'REVIEW' ? 'Review (step 2 of 3)' : 'Final approval (step 3 of 3)'}</strong></div>
            </div>

            {selected.history.length > 0 && (
              <section className={styles.contentSection}>
                <div className={styles.sectionTitle}><span>00</span><h3>Earlier decisions on this version</h3></div>
                <ul className={styles.historyList}>
                  {selected.history.map((entry) => (
                    <li key={`${entry.stage}-${entry.decidedAt}`}>
                      <strong>{historyLabel(entry)}</strong> by {entry.user.name} · {new Date(entry.decidedAt).toLocaleString()}
                      {entry.comment && <p>{entry.comment}</p>}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className={styles.contentSection}>
              <div className={styles.sectionTitle}><span>01</span><h3>Purpose</h3></div>
              <p>{selected.purpose}</p>
            </section>
            <section className={styles.contentSection}>
              <div className={styles.sectionTitle}><span>02</span><h3>Procedure summary</h3></div>
              <p>{selected.procedureSummary}</p>
            </section>

            <div className={styles.supportGrid}>
              <section>
                <div className={styles.sectionTitle}><span>03</span><h3>Compliance</h3></div>
                <p><strong>{selected.standard}</strong><br />Clause {selected.clause}</p>
              </section>
            </div>

            <section className={styles.reviewPanel}>
              <div>
                <p className={styles.sectionLabel}>Decision record</p>
                <h3>What is your decision?</h3>
                <p>{STAGE_TEXT[selected.stage].explain}</p>
              </div>
              <textarea value={comment} onChange={(event) => setComment(event.target.value)} placeholder={selected.stage === 'REVIEW' ? 'Add a review note or the corrections needed...' : 'Add an approval note or correction request...'} rows={4} />
              <div className={styles.actions}>
                <button type="button" className={styles.returnButton} disabled={working} onClick={() => decide('RETURNED_FOR_CORRECTION')}>Return for correction</button>
                <button type="button" className={styles.approveButton} disabled={working} onClick={() => decide('APPROVED')}>{STAGE_TEXT[selected.stage].approve}</button>
              </div>
            </section>
          </article>
        )}
      </section>

      {forms.length > 0 && (
        <section className={styles.formSection} aria-label="Form revisions awaiting approval">
          <div className={styles.queueHeader}>
            <div>
              <p className={styles.sectionLabel}>Level 4 templates</p>
              <h2>Form revisions awaiting your approval</h2>
            </div>
            <span className={styles.count}>{forms.length}</span>
          </div>
          {forms.map((approval) => (
            <FormApprovalCard
              key={approval.id}
              approval={approval}
              onDecided={(message) => {
                setForms((current) => current.filter((item) => item.id !== approval.id));
                setNotice(message);
              }}
            />
          ))}
        </section>
      )}
    </main>
  );
}
