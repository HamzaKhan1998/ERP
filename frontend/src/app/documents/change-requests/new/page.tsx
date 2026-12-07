'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import styles from '../change-requests.module.css';
import { createChangeRequest } from '../change-request-client';
import { SearchSelect } from '../../../components/search-select';
import { DocumentChoice, documentOption, useApiGet } from '../../../lib/api';
import { useQueryParam } from '../../../lib/session';

/** Only approved or published documents can receive a change request (enforced by the backend too). */
const CHANGEABLE = new Set(['APPROVED', 'PUBLISHED']);

export default function NewChangeRequestPage() {
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const documents = useApiGet<DocumentChoice[]>('/documents');
  // Pre-selects the document when arriving from a document's "Raise change request" link.
  const presetDocumentId = useQueryParam('documentId');

  const options = useMemo(
    () => (documents.state === 'ready' ? documents.data.filter((document) => CHANGEABLE.has(document.status)).map(documentOption) : []),
    [documents],
  );

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSaving(true);
    setMessage(null);
    try {
      await createChangeRequest({
        documentId: String(form.get('documentId')).trim(),
        existingRequirement: String(form.get('existingRequirement')),
        proposedChange: String(form.get('proposedChange')),
        reason: String(form.get('reason')),
      });
      setMessage('Change request submitted for Management Representative review.');
      formElement.reset();
      // Drop a pre-selected document from the URL so the fresh form does not offer it again,
      // then remount the form so the document picker is cleared as well.
      if (presetDocumentId) window.history.replaceState(null, '', window.location.pathname);
      setFormKey((key) => key + 1);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Change request could not be submitted');
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}><div><p className={styles.eyebrow}>Document control · Process 2</p><h1>Initiate document change</h1><p>Submit a controlled request describing what exists, what should change, and why.</p></div><Link className={styles.secondaryButton} href="/documents/change-requests">View requests</Link></header>
      {message && <div className={styles.notice} role="status">{message}</div>}
      <form key={formKey} className={styles.form} onSubmit={submit}>
        {documents.state === 'error' ? (
          <label>
            <span>Approved document ID</span>
            <input name="documentId" placeholder="Paste the approved document ID" required />
            <small>The document list could not be loaded ({documents.message}), so paste the document&apos;s ID.</small>
          </label>
        ) : (
          <SearchSelect
            // Remount once documents load so a pre-selected document can be shown.
            key={`${documents.state}-${presetDocumentId ?? ''}`}
            name="documentId"
            label="Approved document"
            options={options}
            defaultValue={presetDocumentId}
            loading={documents.state === 'loading'}
            required
            placeholder="Search by control number or title"
            emptyText="No approved or published documents match. Only those can be changed."
          />
        )}
        <label><span>Existing requirement or wording</span><textarea name="existingRequirement" rows={5} placeholder="What is currently present in the approved document?" required /></label>
        <label><span>Proposed replacement or new requirement</span><textarea name="proposedChange" rows={7} placeholder="What should be changed, added, or replaced?" required /></label>
        <label><span>Reason for change</span><textarea name="reason" rows={5} placeholder="Why is this change required? Consider policy, regulatory, organizational, or operational impact." required /></label>
        <div className={styles.actions}><Link className={styles.secondaryButton} href="/documents/change-requests">Cancel</Link><button className={styles.primaryButton} disabled={saving} type="submit">{saving ? 'Submitting...' : 'Submit change request'}</button></div>
      </form>
    </main>
  );
}
