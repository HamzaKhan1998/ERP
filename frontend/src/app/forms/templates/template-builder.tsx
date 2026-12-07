'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import styles from '../forms.module.css';
import { FormTemplate, TemplateInput, createTemplate, submitTemplate, updateTemplate } from '../forms-client';
import { SearchSelect, SearchSelectOption } from '../../components/search-select';
import { DirectoryPerson, DocumentChoice, documentOption, useApiGet } from '../../lib/api';

type FieldType = 'TEXT' | 'TEXTAREA' | 'NUMBER' | 'DATE' | 'SELECT' | 'CHECKBOX' | 'FILE';
interface BuilderField { id: number; fieldKey: string; label: string; type: FieldType; required: boolean; options: string; }

const fieldTypes: Array<[FieldType, string]> = [['TEXT', 'Short text'], ['TEXTAREA', 'Long text'], ['NUMBER', 'Number'], ['DATE', 'Date'], ['SELECT', 'Dropdown'], ['CHECKBOX', 'Checkbox'], ['FILE', 'File attachment']];
const starterFields: Omit<BuilderField, 'id'>[] = [
  { fieldKey: 'activityDate', label: 'Activity date', type: 'DATE', required: true, options: '' },
  { fieldKey: 'performedBy', label: 'Performed by', type: 'TEXT', required: true, options: '' },
  { fieldKey: 'result', label: 'Result or observation', type: 'TEXTAREA', required: true, options: '' },
];

function initialFields(template?: FormTemplate): BuilderField[] {
  const source = template
    ? template.fields.map((field) => ({
      fieldKey: field.fieldKey,
      label: field.label,
      type: field.type,
      required: field.required,
      options: Array.isArray(field.optionsJson) ? field.optionsJson.map(String).join(', ') : '',
    }))
    : starterFields;
  return source.map((field, index) => ({ ...field, id: index + 1 }));
}

/**
 * The Level 4 template builder. Without `template` it creates a template and submits
 * revision 1 to the chosen approver; with `template` it edits a draft or returned
 * revision and can resubmit it.
 */
export function TemplateBuilder({ template }: { template?: FormTemplate }) {
  const router = useRouter();
  const [fields, setFields] = useState(() => initialFields(template));
  const [nextId, setNextId] = useState(() => fields.length + 1);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const documents = useApiGet<DocumentChoice[]>('/documents');
  const people = useApiGet<DirectoryPerson[]>('/directory/people');
  const lastApproval = template?.latestVersion?.approvals[0];

  // Any controlled document except retired ones can be a form's parent procedure or work instruction.
  const parentOptions = useMemo(
    () => (documents.state === 'ready' ? documents.data.filter((document) => document.status !== 'RETIRED').map(documentOption) : []),
    [documents],
  );
  const approverOptions = useMemo<SearchSelectOption[]>(
    () => (people.state === 'ready' ? people.data.filter((person) => person.status !== 'SUSPENDED').map((person) => ({
      value: person.id,
      label: person.name,
      description: [person.designation ?? 'No designation', person.email].join(' · '),
    })) : []),
    [people],
  );

  const updateField = (id: number, patch: Partial<BuilderField>) => setFields((current) => current.map((field) => field.id === id ? { ...field, ...patch } : field));
  const addField = () => { setFields((current) => [...current, { id: nextId, fieldKey: `field${nextId}`, label: 'New field', type: 'TEXT', required: false, options: '' }]); setNextId((id) => id + 1); };
  const removeField = (id: number) => { if (fields.length > 1) setFields((current) => current.filter((field) => field.id !== id)); };
  const moveField = (id: number, direction: -1 | 1) => setFields((current) => {
    const index = current.findIndex((field) => field.id === id);
    const next = index + direction;
    if (index < 0 || next < 0 || next >= current.length) return current;
    const result = [...current];
    [result[index], result[next]] = [result[next], result[index]];
    return result;
  });

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const sendForApproval = !template || submitter?.dataset.action === 'submit-approval';
    const approverId = String(form.get('approverId') || '');
    const invalid = fields.some((field) => !field.label.trim() || !field.fieldKey.trim() || (field.type === 'SELECT' && !field.options.trim()));
    if (invalid) { setMessage('Every field needs a label and key. Dropdowns also need options.'); return; }
    if (sendForApproval && !approverId) { setMessage('Choose who approves this form.'); return; }

    const input: TemplateInput = {
      title: String(form.get('title')),
      controlNumber: String(form.get('controlNumber')),
      description: String(form.get('description') || ''),
      documentId: String(form.get('documentId') || '').trim() || undefined,
      fields: fields.map((field) => ({
        fieldKey: field.fieldKey.trim(),
        label: field.label.trim(),
        type: field.type,
        required: field.required,
        options: field.type === 'SELECT' ? field.options.split(',').map((option) => option.trim()).filter(Boolean) : undefined,
      })),
    };
    setSaving(true); setMessage(null);
    try {
      let saved: FormTemplate;
      if (template) {
        saved = await updateTemplate(template.id, input);
        if (sendForApproval) saved = await submitTemplate(template.id, approverId);
      } else {
        saved = await createTemplate({ ...input, approverId });
      }
      router.push(`/forms/${saved.id}?saved=${sendForApproval ? 'submitted' : 'draft'}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Template could not be saved');
      setSaving(false);
    }
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Level 4 · Blank template</p>
          <h1>{template ? `Edit ${template.controlNumber}` : 'Create a form template'}</h1>
          <p>{template
            ? 'Change the draft revision, then submit it to an approver. Records can be completed once it is approved.'
            : 'Define the controlled blank form that personnel will complete when a procedure or work instruction is performed. It is sent to the approver you choose, and records can be completed once it is approved.'}</p>
        </div>
        <Link className={styles.secondaryButton} href={template ? `/forms/${template.id}` : '/forms'}>{template ? 'Back to the form' : 'Back to forms'}</Link>
      </header>
      {template?.approvalStatus === 'RETURNED' && lastApproval && (
        <div className={styles.returnedNote} role="note">
          <strong>Returned for correction by {lastApproval.reviewedBy?.name ?? 'the approver'}</strong>
          <p>{lastApproval.comment || 'No comment was given.'}</p>
        </div>
      )}
      {message && <p className={styles.notice} role="status">{message}</p>}
      <form className={styles.form} onSubmit={submit}>
        <label><span>Form title</span><input name="title" defaultValue={template?.title} placeholder="e.g. Incoming Material Inspection Form" required /></label>
        <label><span>Form control number</span><input name="controlNumber" defaultValue={template?.controlNumber} placeholder="FR-QA-001" required /></label>
        <label><span>Description</span><textarea name="description" defaultValue={template?.description ?? ''} rows={4} placeholder="Explain which procedure or work instruction requires this form." /></label>
        {documents.state === 'error'
          ? <label><span>Parent procedure or work instruction ID (optional)</span><input name="documentId" defaultValue={template?.documentId ?? ''} placeholder="Paste the controlled document ID this form belongs to" /><small>The document list could not be loaded ({documents.message}), so paste the document&apos;s ID.</small></label>
          : <SearchSelect name="documentId" label="Parent procedure or work instruction (optional)" options={parentOptions} defaultValue={template?.documentId} loading={documents.state === 'loading'} placeholder="Search by control number or title" emptyText="No matching documents" />}
        <section className={styles.builder}>
          <div className={styles.heading}><div><p className={styles.sectionLabel}>Template fields</p><h2>Design the blank form</h2></div><span>{fields.length} fields</span></div>
          <div className={styles.builderList}>
            {fields.map((field, index) => (
              <article className={styles.builderField} key={field.id}>
                <div className={styles.builderFieldTop}>
                  <strong>Field {index + 1}</strong>
                  <div className={styles.reorder}>
                    <button type="button" title="Move field up" disabled={index === 0} onClick={() => moveField(field.id, -1)}>↑</button>
                    <button type="button" title="Move field down" disabled={index === fields.length - 1} onClick={() => moveField(field.id, 1)}>↓</button>
                    <button type="button" title="Remove field" onClick={() => removeField(field.id)}>×</button>
                  </div>
                </div>
                <div className={styles.builderGrid}>
                  <label><span>Field label</span><input value={field.label} onChange={(event) => updateField(field.id, { label: event.target.value })} /></label>
                  <label><span>Field key</span><input value={field.fieldKey} onChange={(event) => updateField(field.id, { fieldKey: event.target.value.replace(/\s+/g, '_') })} /></label>
                  <label><span>Field type</span><select value={field.type} onChange={(event) => updateField(field.id, { type: event.target.value as FieldType })}>{fieldTypes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
                  <label className={styles.checkboxField}><input type="checkbox" checked={field.required} onChange={(event) => updateField(field.id, { required: event.target.checked })} /><span>Required field</span></label>
                </div>
                {field.type === 'SELECT' && (
                  <label><span>Dropdown options</span><input value={field.options} onChange={(event) => updateField(field.id, { options: event.target.value })} placeholder="Accepted, Rejected, Pending" /><small>Separate options with commas.</small></label>
                )}
              </article>
            ))}
          </div>
          <button type="button" className={styles.addFieldButton} onClick={addField}>+ Add field</button>
        </section>
        {people.state === 'error'
          ? <p className={styles.notice}>The company directory could not be loaded ({people.message}), so an approver cannot be chosen right now.</p>
          : <SearchSelect name="approverId" label="Approved by" options={approverOptions} defaultValue={lastApproval?.reviewedBy?.id} loading={people.state === 'loading'} required={!template} placeholder="Search by name, email, or designation" emptyText="No matching people in your company" />}
        <div className={styles.actions}>
          <Link className={styles.secondaryButton} href={template ? `/forms/${template.id}` : '/forms'}>Cancel</Link>
          {template && <button className={styles.secondaryButton} disabled={saving} type="submit">{saving ? 'Saving...' : 'Save changes'}</button>}
          <button className={styles.primaryButton} disabled={saving} type="submit" data-action="submit-approval">
            {saving ? 'Saving...' : template ? 'Save and submit for approval' : 'Create and submit for approval'}
          </button>
        </div>
      </form>
    </main>
  );
}
