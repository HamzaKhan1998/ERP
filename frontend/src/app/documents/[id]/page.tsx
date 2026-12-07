'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import styles from './document-detail.module.css';
import { DocumentDetail, downloadFile, getDocument, publishVersion, submitDocument } from '../documents-client';
import { SessionUser, useCurrentUser, useQueryParam } from '../../lib/session';

type Version = DocumentDetail['versions'][number];

const EDITABLE = ['DRAFT', 'RETURNED_FOR_CORRECTION'];

const SAVED_MESSAGES: Record<string, string> = {
  draft: 'Draft saved. You can keep editing it until you submit it for review.',
  submitted: 'Submitted. The Reviewed By person has been asked to review it.',
};

function decisionLabel(approval: Version['approvals'][number]) {
  if (approval.stage === 'REVIEW') return approval.decision === 'APPROVED' ? 'Reviewed' : 'Returned at review';
  return approval.decision === 'APPROVED' ? 'Approved' : 'Returned at approval';
}

const formatDate = (value: string | null) => (value ? new Date(value).toLocaleDateString() : null);

/** Who may change or submit the draft: Prepared By, its creator, or a Tenant/Platform Admin (the backend enforces the same rule). */
function canEdit(user: SessionUser | null, document: DocumentDetail, version: Version | undefined) {
  if (!user || !version) return false;
  const preparedBy = version.assignments.find((item) => item.type === 'PREPARED_BY')?.user.id;
  return user.scope === 'PLATFORM_ADMIN' || user.isTenantAdmin || user.id === document.createdById || user.id === preparedBy;
}

/** Prepared → Reviewed → Approved → Published for the latest version. */
function WorkflowTracker({ document, version }: { document: DocumentDetail; version: Version }) {
  const assignee = (type: string) => version.assignments.find((item) => item.type === type);
  const prepared = assignee('PREPARED_BY');
  const reviewed = assignee('REVIEWED_BY');
  const approved = assignee('APPROVED_BY');
  const published = version.status === 'CURRENT';
  const waitingFor: Record<string, string> = {
    DRAFT: 'PREPARED_BY',
    RETURNED_FOR_CORRECTION: 'PREPARED_BY',
    PENDING_REVIEW: 'REVIEWED_BY',
    PENDING_APPROVAL: 'APPROVED_BY',
    APPROVED: 'PUBLISH',
  };
  const current = published ? null : waitingFor[document.status];

  const steps = [
    { key: 'PREPARED_BY', label: 'Prepared', person: prepared?.user.name, done: Boolean(prepared?.completedAt) || published, date: prepared?.completedAt, waiting: 'Being prepared' },
    { key: 'REVIEWED_BY', label: 'Reviewed', person: reviewed?.user.name, done: Boolean(reviewed?.completedAt) || published, date: reviewed?.completedAt, waiting: 'Waiting for review' },
    { key: 'APPROVED_BY', label: 'Approved', person: approved?.user.name, done: Boolean(approved?.completedAt) || published, date: approved?.completedAt, waiting: 'Waiting for approval' },
    { key: 'PUBLISH', label: 'Published', person: 'Tenant Admin', done: published, date: published ? version.effectiveDate : null, waiting: 'Ready to publish' },
  ];

  return (
    <ol className={styles.workflow} aria-label="Approval workflow">
      {steps.map((step) => {
        const state = step.done ? 'done' : step.key === current ? 'current' : 'upcoming';
        return (
          <li key={step.key} className={`${styles.workflowStep} ${styles[state]}`} aria-current={state === 'current' ? 'step' : undefined}>
            <span className={styles.workflowLabel}>{step.label}</span>
            <strong>{step.person ?? 'Unassigned'}</strong>
            <small>{step.done ? (formatDate(step.date ?? null) ?? 'Done') : state === 'current' ? step.waiting : 'Not yet'}</small>
          </li>
        );
      })}
    </ol>
  );
}

export default function DocumentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const user = useCurrentUser();
  const saved = useQueryParam('saved');
  const [document, setDocument] = useState<DocumentDetail | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    getDocument(id).then(setDocument).catch((error) => setMessage(error instanceof Error ? error.message : 'Document could not be loaded'));
  }, [id]);

  async function run(key: string, action: () => Promise<unknown>, success: string) {
    try {
      setWorking(key);
      setNotice(null);
      await action();
      setDocument(await getDocument(id));
      setNotice(success);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'The action could not be completed');
    } finally {
      setWorking(null);
    }
  }

  function handlePublish(versionId: string) {
    if (!confirm('Publish this version? It becomes the current approved document, earlier versions are superseded, and release notifications and training tasks are issued.')) return;
    void run(`publish-${versionId}`, () => publishVersion(versionId), 'Version published. Release notifications and training tasks have been issued.');
  }

  function handleSubmit() {
    void run('submit', () => submitDocument(id), SAVED_MESSAGES.submitted);
  }

  async function handleFileDownload(fileId: string) {
    try {
      setDownloadingId(fileId);
      await downloadFile(fileId);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'File download failed');
    } finally {
      setDownloadingId(null);
    }
  }

  if (message) return <main className={styles.page}><p className={styles.notice}>{message}</p><Link className={styles.primaryButton} href="/documents">Back to master list</Link></main>;
  if (!document) return <main className={styles.page}><p className={styles.empty}>Loading document...</p></main>;

  const latest = document.versions[0];
  const editable = EDITABLE.includes(document.status) && latest?.status === 'DRAFT';
  const mayEdit = editable && canEdit(user, document, latest);
  const lastReturn = document.status === 'RETURNED_FOR_CORRECTION'
    ? latest?.approvals.find((approval) => approval.decision === 'RETURNED_FOR_CORRECTION')
    : undefined;
  const shownNotice = notice ?? (saved ? SAVED_MESSAGES[saved] : null);

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Controlled document detail</p>
          <h1>{document.title}</h1>
          <p>{document.controlNumber} · {document.level.replace('_', ' ')} · {document.tenant.name}</p>
        </div>
        <div className={styles.headerActions}>
          {mayEdit && <Link className={styles.secondaryButton} href={`/documents/procedures/${document.id}/edit`}>Edit draft</Link>}
          {mayEdit && (
            <button type="button" className={styles.primaryButton} disabled={working === 'submit'} onClick={handleSubmit}>
              {working === 'submit' ? 'Submitting...' : 'Submit for review'}
            </button>
          )}
          {(document.status === 'PUBLISHED' || document.status === 'APPROVED') && (
            <Link className={styles.secondaryButton} href={`/documents/change-requests/new?documentId=${document.id}`}>Raise change request</Link>
          )}
          <Link className={mayEdit ? styles.secondaryButton : styles.primaryButton} href="/documents">Back to master list</Link>
        </div>
      </header>

      {shownNotice && <p className={styles.notice} role="status">{shownNotice}</p>}
      {lastReturn && (
        <div className={styles.returnedNote} role="note">
          <strong>Returned for correction by {lastReturn.user.name} at the {lastReturn.stage === 'REVIEW' ? 'review' : 'approval'} step · {new Date(lastReturn.decidedAt).toLocaleString()}</strong>
          <p>{lastReturn.comment || 'No comment was given.'}</p>
          {!mayEdit && <p>The Prepared By person can edit the document and submit it again.</p>}
        </div>
      )}

      <section className={styles.detailPanel}>
        <div className={styles.detailTop}>
          <div><span className={styles.documentNumber}>Document status</span><strong className={styles.detailStatus}>{document.status.replaceAll('_', ' ')}</strong></div>
          <div><span className={styles.documentNumber}>Tenant subdomain</span><strong>{document.tenant.subdomain}.erp.local</strong></div>
        </div>

        {latest && document.status !== 'RETIRED' && <WorkflowTracker document={document} version={latest} />}

        {document.versions.map((version) => (
          <article className={styles.version} key={version.id}>
            <div className={styles.versionHeader}>
              <div><span className={styles.documentNumber}>{version.versionLabel}</span><h2>Version {version.revisionNumber}</h2></div>
              <div>
                <span className={styles.versionState}>{version.status}</span>
                {document.status === 'APPROVED' && version.status === 'APPROVED' && (user?.isTenantAdmin || user?.scope === 'PLATFORM_ADMIN') && (
                  <button type="button" className={styles.primaryButton} disabled={working === `publish-${version.id}`} onClick={() => handlePublish(version.id)}>
                    {working === `publish-${version.id}` ? 'Publishing...' : 'Publish version'}
                  </button>
                )}
              </div>
            </div>
            <div className={styles.detailGrid}>
              <div><span>Effective date</span><strong>{formatDate(version.effectiveDate) ?? 'Not set'}</strong></div>
              <div><span>Next review</span><strong>{formatDate(version.nextReviewDate) ?? 'Not scheduled'}</strong></div>
              <div><span>Prepared By</span><strong>{version.assignments.find((item) => item.type === 'PREPARED_BY')?.user.name || 'Unassigned'}</strong></div>
              <div><span>Reviewed By</span><strong>{version.assignments.find((item) => item.type === 'REVIEWED_BY')?.user.name || 'Unassigned'}</strong></div>
              <div><span>Approved By</span><strong>{version.assignments.find((item) => item.type === 'APPROVED_BY')?.user.name || 'Unassigned'}</strong></div>
            </div>
            <section className={styles.detailContent}>
              <h3>Purpose</h3><p>{version.purpose || 'Not provided.'}</p>
              <h3>Scope</h3><p>{version.scope || 'Not provided.'}</p>
              <h3>Procedure</h3><p>{version.procedureContent || 'Not provided.'}</p>
            </section>
            <div className={styles.detailColumns}>
              <div>
                <h3>Compliance</h3>
                {version.complianceRefs.length
                  ? version.complianceRefs.map((reference) => <p key={`${reference.standard}-${reference.clause}`}>{reference.standard}{reference.edition ? ` · ${reference.edition}` : ''}<br />Clause {reference.clause}</p>)
                  : <p>None recorded.</p>}
              </div>
              <div>
                <h3>Revision history</h3>
                {version.revisionHistory.length
                  ? version.revisionHistory.map((item) => <p key={`${item.revisionNumber}-${item.createdAt}`}>{item.revisionNumber}: {item.changeDescription}</p>)
                  : <p>None recorded.</p>}
              </div>
              <div>
                <h3>Files</h3>
                {version.files.length
                  ? version.files.map((file) => (
                    <p key={file.id}>
                      <button type="button" className={styles.fileLink} disabled={downloadingId === file.id} onClick={() => handleFileDownload(file.id)}>
                        {downloadingId === file.id ? 'Downloading...' : file.originalName}
                      </button>
                      <br /><small>{file.mimeType}</small>
                    </p>
                  ))
                  : <p>No attachments.</p>}
              </div>
            </div>
            <div className={styles.approvalHistory}>
              <h3>Review and approval history</h3>
              {version.approvals.length
                ? version.approvals.map((approval) => (
                  <p key={`${approval.stage}-${approval.decidedAt}`}>
                    <strong>{decisionLabel(approval)}</strong> by {approval.user.name} · {new Date(approval.decidedAt).toLocaleString()}{approval.comment ? ` · ${approval.comment}` : ''}
                  </p>
                ))
                : <p>No review or approval decisions recorded.</p>}
            </div>
          </article>
        ))}
      </section>
    </main>
  );
}
