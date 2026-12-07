'use client';

import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import styles from '../forms.module.css';
import { APPROVAL_LABELS, FormTemplate, createRecord, getTemplate, submitTemplate, uploadRecordFile } from '../forms-client';
import { SearchSelect, SearchSelectOption } from '../../components/search-select';
import { DirectoryPerson, useApiGet } from '../../lib/api';
import { useQueryParam } from '../../lib/session';

const SAVED_MESSAGES: Record<string, string> = {
  draft: 'Changes saved. Submit the form for approval when it is ready.',
  submitted: 'Submitted for approval. Records can be completed once the approver approves it.',
};

/** Approval status of a form that has no approved revision yet, with submit / edit actions. */
function ApprovalStatusPanel({ template, onChanged }: { template: FormTemplate; onChanged: (template: FormTemplate, message: string) => void }) {
  const people = useApiGet<DirectoryPerson[]>('/directory/people');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const approval = template.latestVersion?.approvals[0];
  const options = useMemo<SearchSelectOption[]>(
    () => (people.state === 'ready' ? people.data.filter((person) => person.status !== 'SUSPENDED').map((person) => ({
      value: person.id, label: person.name, description: [person.designation ?? 'No designation', person.email].join(' · '),
    })) : []),
    [people],
  );

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const approverId = String(new FormData(event.currentTarget).get('approverId') || '');
    if (!approverId) { setError('Choose who approves this form.'); return; }
    setWorking(true); setError(null);
    try {
      onChanged(await submitTemplate(template.id, approverId), SAVED_MESSAGES.submitted);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The form could not be submitted');
    } finally {
      setWorking(false);
    }
  }

  return (
    <section className={styles.statusPanel}>
      <span className={`${styles.badge} ${styles[`badge_${template.approvalStatus}`]}`}>{APPROVAL_LABELS[template.approvalStatus]}</span>
      {template.approvalStatus === 'PENDING_APPROVAL' && (
        <>
          <h2>Waiting for {approval?.reviewedBy?.name ?? 'the approver'}</h2>
          <p>Revision {template.latestVersion?.revisionNumber} was submitted{approval?.submittedBy ? ` by ${approval.submittedBy.name}` : ''}{approval?.submittedAt ? ` on ${new Date(approval.submittedAt).toLocaleDateString()}` : ''}. Records can be completed once it is approved.</p>
        </>
      )}
      {template.approvalStatus === 'RETURNED' && (
        <>
          <h2>Returned for correction by {approval?.reviewedBy?.name ?? 'the approver'}</h2>
          <p>{approval?.comment || 'No comment was given.'}</p>
        </>
      )}
      {template.approvalStatus === 'NOT_SUBMITTED' && (
        <>
          <h2>Not yet submitted for approval</h2>
          <p>Choose an approver. Records can be completed once they approve this revision.</p>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {template.approvalStatus !== 'PENDING_APPROVAL' && (
        <form className={styles.inlineActions} onSubmit={submit}>
          <div>
            <SearchSelect name="approverId" label="Approved by" options={options} defaultValue={approval?.reviewedBy?.id} loading={people.state === 'loading'} required placeholder="Search by name, email, or designation" emptyText="No matching people in your company" />
          </div>
          <Link className={styles.secondaryButton} href={`/forms/templates/${template.id}/edit`}>Edit form</Link>
          <button className={styles.primaryButton} type="submit" disabled={working}>{working ? 'Submitting...' : template.approvalStatus === 'RETURNED' ? 'Resubmit for approval' : 'Submit for approval'}</button>
        </form>
      )}
    </section>
  );
}

export default function CompleteRecordPage() {
  const params = useParams<{ id: string }>();
  const saved = useQueryParam('saved');
  const [template, setTemplate] = useState<FormTemplate | null>(null);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => { getTemplate(params.id).then(setTemplate).catch((error) => setMessage(error instanceof Error ? error.message : 'Template could not be loaded')); }, [params.id]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSaving(true);
    try {
      const record = await createRecord({ templateId: params.id, values });
      const files = form.getAll('fileAttachments').filter((value): value is File => value instanceof File && value.size > 0);
      for (const file of files) await uploadRecordFile(record.id, file);
      setMessage('Completed form saved as a quality record.');
      setValues({});
    }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Quality record could not be saved'); }
    finally { setSaving(false); }
  }

  const fields = template?.currentVersion?.fields ?? [];
  const shownMessage = message ?? (saved ? SAVED_MESSAGES[saved] : null);

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Level 4 · {template?.currentVersion ? `Completed record · Rev ${template.currentVersion.revisionNumber}` : 'Blank template'}</p>
          <h1>{template?.title || 'Complete form'}</h1>
          <p>Once submitted, the captured data becomes a quality record. The blank template remains controlled separately.</p>
        </div>
        <Link className={styles.secondaryButton} href="/forms">Back to forms</Link>
      </header>
      {shownMessage && <p className={styles.notice} role="status">{shownMessage}</p>}
      {template && template.approvalStatus !== 'APPROVED' && (
        <ApprovalStatusPanel template={template} onChanged={(next, note) => { setTemplate(next); setMessage(note); }} />
      )}
      {template?.currentVersion && (
        <form className={styles.form} onSubmit={submit}>
          {fields.map((field) => (
            <label className={styles.field} key={field.id}>
              <span>{field.label}{field.required ? ' *' : ''}</span>
              {field.type === 'TEXTAREA' ? <textarea rows={5} required={field.required} value={String(values[field.fieldKey] || '')} onChange={(event) => setValues({ ...values, [field.fieldKey]: event.target.value })} />
                : field.type === 'SELECT' ? <select required={field.required} value={String(values[field.fieldKey] || '')} onChange={(event) => setValues({ ...values, [field.fieldKey]: event.target.value })}><option value="">Select...</option>{(Array.isArray(field.optionsJson) ? field.optionsJson.map(String) : []).map((option) => <option key={option} value={option}>{option}</option>)}</select>
                : field.type === 'CHECKBOX' ? <input type="checkbox" checked={Boolean(values[field.fieldKey])} onChange={(event) => setValues({ ...values, [field.fieldKey]: event.target.checked })} />
                : field.type === 'FILE' ? <input name="fileAttachments" type="file" accept="application/pdf,image/jpeg,image/png" multiple required={field.required} onChange={(event) => setValues({ ...values, [field.fieldKey]: event.target.files?.length ? `${event.target.files.length} file(s)` : '' })} />
                : <input type={field.type === 'DATE' ? 'date' : field.type === 'NUMBER' ? 'number' : 'text'} required={field.required} value={String(values[field.fieldKey] || '')} onChange={(event) => setValues({ ...values, [field.fieldKey]: event.target.value })} />}
            </label>
          ))}
          <div className={styles.actions}><button className={styles.primaryButton} disabled={saving} type="submit">{saving ? 'Saving...' : 'Submit quality record'}</button></div>
        </form>
      )}
    </main>
  );
}
