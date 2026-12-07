'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import styles from './procedure-form.module.css';
import { ProcedureContent, createProcedure, submitProcedure, updateProcedure, uploadProcedureFile } from './procedure-client';
import { SearchSelect, SearchSelectOption } from '../../components/search-select';
import { DirectoryPerson, Loadable, useApiGet } from '../../lib/api';

const designations = [
  'CEO / Managing Director',
  'General Manager',
  'Management Representative',
  'Departmental Head',
  'Departmental Manager',
  'Process Owner',
];

const standards = [
  'ISO 9001:2015',
  'API Spec Q1',
  'API Spec Q2',
  'ISO 14001:2015',
  'ISO 45001:2018',
];

const reviewIntervals = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/** An approval-chain step as stored on the document. */
export interface AssignedPerson {
  email: string;
  designation: string | null;
}

/** Values of an existing draft, for the edit form. */
export interface ProcedureDraft {
  documentId: string;
  versionId: string;
  status: string;
  /** A revision of an already-issued document: its control number is fixed and it takes effect when published. */
  isRevision: boolean;
  title: string;
  controlNumber: string;
  versionLabel: string;
  effectiveDate: string;
  reviewIntervalYears: number;
  preparedBy: AssignedPerson | null;
  reviewedBy: AssignedPerson | null;
  approvedBy: AssignedPerson | null;
  purpose: string;
  scope: string;
  responsibilities: string;
  procedureContent: string;
  recordsDescription: string;
  relatedDocuments: string;
  complianceStandard: string;
  complianceClause: string;
  complianceNote: string;
  revisionPageNumber: string;
  revisionDescription: string;
  /** The comment from the reviewer or approver who returned it, if it was returned. */
  returned: { by: string; step: string; comment: string | null } | null;
}

/**
 * One step of the approval chain: a designation filter (people with that designation
 * are suggested first) and a picker for the person. The person's email is submitted
 * under `name`. Falls back to an email field if the directory cannot be loaded.
 */
function ApprovalRolePicker({ step, role, name, defaultDesignation, assigned, people }: {
  step: string;
  role: string;
  name: string;
  defaultDesignation: string;
  assigned: AssignedPerson | null;
  people: Loadable<DirectoryPerson[]>;
}) {
  const [designation, setDesignation] = useState(
    assigned?.designation && designations.includes(assigned.designation) ? assigned.designation : defaultDesignation,
  );

  const options = useMemo<SearchSelectOption[]>(() => {
    const everyone = people.state === 'ready' ? people.data : [];
    const toOption = (person: DirectoryPerson, group: string): SearchSelectOption => ({
      value: person.email,
      label: person.name,
      description: [person.designation ?? 'No designation', person.email, person.status === 'INVITED' ? 'invited, not yet active' : null].filter(Boolean).join(' · '),
      group,
    });
    const suggested = everyone.filter((person) => person.designation === designation);
    const others = everyone.filter((person) => person.designation !== designation);
    return [
      ...suggested.map((person) => toOption(person, `Suggested: ${designation}`)),
      ...others.map((person) => toOption(person, suggested.length ? 'Everyone else' : 'Everyone')),
    ];
  }, [people, designation]);

  return (
    <div className={styles.approvalCard}>
      <span className={styles.approvalStep}>{step}</span>
      <strong>{role}</strong>
      <label className={styles.designationField}>
        <span>Designation</span>
        <select name={`${name}Designation`} value={designation} onChange={(event) => setDesignation(event.target.value)}>
          {designations.map((item) => <option key={item}>{item}</option>)}
        </select>
      </label>
      {people.state === 'error' ? (
        <input name={name} type="email" required defaultValue={assigned?.email} placeholder="Person's email address" aria-label={`${step} email address`} />
      ) : (
        <SearchSelect
          name={name}
          label={`${step} person`}
          options={options}
          defaultValue={assigned?.email}
          loading={people.state === 'loading'}
          required
          placeholder="Search by name, email, or designation"
          emptyText="No matching people in your company"
        />
      )}
    </div>
  );
}

function readContent(form: FormData): ProcedureContent {
  const text = (name: string) => String(form.get(name) || '');
  return {
    title: text('title'),
    controlNumber: text('controlNumber'),
    versionLabel: text('revision'),
    effectiveDate: text('effectiveDate'),
    reviewIntervalYears: Number(text('reviewInterval')) || 3,
    preparedByEmail: text('preparedBy'),
    reviewedByEmail: text('reviewedBy'),
    approvedByEmail: text('approvedBy'),
    purpose: text('purpose'),
    scope: text('scope'),
    responsibilities: text('responsibilities'),
    procedureContent: text('procedure'),
    recordsDescription: text('records'),
    relatedDocuments: text('relatedDocuments'),
    complianceNote: text('complianceNote'),
    complianceStandard: text('standard'),
    complianceClause: text('clause'),
    revisionPageNumber: text('historyPage'),
    revisionDescription: text('historyDescription'),
  };
}

/**
 * The structured Level 2 procedure form. Without `draft` it creates a new procedure;
 * with `draft` it edits that draft or returned document. Saving or submitting opens
 * the document's detail page.
 */
export function ProcedureForm({ draft }: { draft?: ProcedureDraft }) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const people = useApiGet<DirectoryPerson[]>('/directory/people');
  const editing = Boolean(draft);

  async function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const submitForReview = submitter?.dataset.action === 'submit-review';
    setMessage(null);
    setSaving(true);

    try {
      const content = readContent(form);
      const saved = draft
        ? await updateProcedure(draft.documentId, content)
        : await createProcedure({ ...content, revisionNumber: 1 });

      const files = form.getAll('attachments').filter((value): value is File => value instanceof File && value.size > 0);
      for (const file of files) {
        await uploadProcedureFile(saved.id, saved.versions[0].id, file);
      }
      if (submitForReview) {
        await submitProcedure(saved.id);
      }
      router.push(`/documents/${saved.id}?saved=${submitForReview ? 'submitted' : 'draft'}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The procedure could not be saved');
      setSaving(false);
    }
  }

  const intervals = draft && !reviewIntervals.includes(draft.reviewIntervalYears)
    ? [...reviewIntervals, draft.reviewIntervalYears].sort((a, b) => a - b)
    : reviewIntervals;

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Level 2 · Quality System Procedure</p>
          <h1>{draft ? `Edit ${draft.controlNumber}` : 'Create a controlled procedure'}</h1>
          <p className={styles.lede}>
            {draft
              ? 'Update the procedure and its approval chain, then submit it to the Reviewed By person when it is ready.'
              : 'Build the procedure in a structured format, assign its approval chain, and route it for review when ready.'}
          </p>
        </div>
        <div className={styles.headerMeta}>
          <span>Document status</span>
          <strong>{draft?.status === 'RETURNED_FOR_CORRECTION' ? 'Returned for correction' : 'Draft'}</strong>
          <small>{draft?.isRevision ? `${draft.versionLabel} · the current issue stays in force until this is published` : 'Not yet visible as an approved document'}</small>
        </div>
      </header>

      {draft?.returned && (
        <div className={styles.returnedNote} role="note">
          <strong>Returned by {draft.returned.by} at the {draft.returned.step} step</strong>
          <p>{draft.returned.comment || 'No comment was given.'}</p>
        </div>
      )}

      {message && <div className={styles.toast} role="status">{message}</div>}

      <form className={styles.form} onSubmit={handleSave}>
        <section className={styles.panel}>
          <div className={styles.panelHeading}>
            <div>
              <p className={styles.sectionNumber}>01</p>
              <h2>Document identity</h2>
            </div>
            <p>Controlled metadata used in the document header and master list.</p>
          </div>
          <div className={styles.fieldGrid}>
            <label className={styles.field}>
              <span>Procedure title</span>
              <input name="title" defaultValue={draft?.title} placeholder="e.g. Supplier Evaluation and Control" required />
            </label>
            <label className={styles.field}>
              <span>Procedure control number</span>
              <input name="controlNumber" defaultValue={draft?.controlNumber} placeholder="QSP-PR-001" required readOnly={draft?.isRevision} title={draft?.isRevision ? 'A revision keeps the control number of the issued document' : undefined} />
            </label>
            <label className={styles.field}>
              <span>Issue / revision</span>
              <input name="revision" defaultValue={draft?.versionLabel ?? 'Issue 1'} required />
            </label>
            <label className={styles.field}>
              <span>Review interval</span>
              <select name="reviewInterval" defaultValue={String(draft?.reviewIntervalYears ?? 3)}>
                {intervals.map((years) => <option key={years} value={years}>{years} {years === 1 ? 'year' : 'years'}</option>)}
              </select>
            </label>
            <label className={styles.field}>
              <span>Process owner department</span>
              <select name="department" defaultValue="">
                <option value="">Select department...</option>
                <option>Procurement</option>
                <option>Production</option>
                <option>Quality Assurance</option>
                <option>Sales and Marketing</option>
                <option>HR and Administration</option>
                <option>Information Technology</option>
              </select>
            </label>
            <label className={styles.field}>
              <span>Effective date</span>
              <input type="date" name="effectiveDate" defaultValue={draft?.effectiveDate} />
              {draft?.isRevision && <small className={styles.fieldHint}>Leave empty to take effect when the revision is published.</small>}
            </label>
          </div>
        </section>

        <section className={styles.panel}>
          <div className={styles.panelHeading}>
            <div>
              <p className={styles.sectionNumber}>07</p>
              <h2>Supporting files</h2>
            </div>
            <p>{editing ? 'Add more PDFs, drawings, specifications, or images to this version. Files already attached stay attached.' : 'Attach supporting PDFs, drawings, specifications, or images to this procedure version.'}</p>
          </div>
          <label className={styles.field}>
            <span>PDF or image attachments</span>
            <input name="attachments" type="file" accept="application/pdf,image/jpeg,image/png" multiple />
          </label>
          <p className={styles.fileHint}>Supported formats: PDF, JPEG, and PNG. Maximum size: 10 MB per file.</p>
        </section>

        <section className={styles.panel}>
          <div className={styles.panelHeading}>
            <div>
              <p className={styles.sectionNumber}>02</p>
              <h2>Ownership and approval</h2>
            </div>
            <p>Submitting sends the procedure to Reviewed By first, then to Approved By for final sign-off.</p>
          </div>
          <div className={styles.approvalGrid}>
            <ApprovalRolePicker step="Prepared By" role="Process owner" name="preparedBy" defaultDesignation="Departmental Head" assigned={draft?.preparedBy ?? null} people={people} />
            <ApprovalRolePicker step="Reviewed By" role="Management review" name="reviewedBy" defaultDesignation="Management Representative" assigned={draft?.reviewedBy ?? null} people={people} />
            <ApprovalRolePicker step="Approved By" role="Final authority" name="approvedBy" defaultDesignation="CEO / Managing Director" assigned={draft?.approvedBy ?? null} people={people} />
          </div>
          {people.state === 'error' && (
            <p className={styles.pickerNote}>The company directory could not be loaded ({people.message}), so enter each person&apos;s email address.</p>
          )}
        </section>

        <section className={styles.panel}>
          <div className={styles.panelHeading}>
            <div>
              <p className={styles.sectionNumber}>03</p>
              <h2>Procedure content</h2>
            </div>
            <p>These sections become the controlled body of the procedure.</p>
          </div>
          <div className={styles.contentFields}>
            <label className={styles.field}>
              <span>1.0 Purpose</span>
              <textarea name="purpose" defaultValue={draft?.purpose} placeholder="Why does this procedure exist? What requirement or process does it address?" rows={4} required />
            </label>
            <label className={styles.field}>
              <span>2.0 Scope</span>
              <textarea name="scope" defaultValue={draft?.scope} placeholder="Define the departments, activities, products, or locations covered by this procedure." rows={4} required />
            </label>
            <label className={styles.field}>
              <span>3.0 Responsibilities</span>
              <textarea name="responsibilities" defaultValue={draft?.responsibilities} placeholder="Describe responsibilities by designation or department." rows={5} required />
            </label>
            <label className={styles.field}>
              <span>4.0 Procedure</span>
              <textarea name="procedure" defaultValue={draft?.procedureContent} placeholder="Describe the process steps, controls, inputs, outputs, and required evidence." rows={10} required />
            </label>
          </div>
        </section>

        <section className={styles.panel}>
          <div className={styles.panelHeading}>
            <div>
              <p className={styles.sectionNumber}>04</p>
              <h2>Records and related documents</h2>
            </div>
            <p>Link blank Level 4 templates and related controlled documents.</p>
          </div>
          <div className={styles.fieldGrid}>
            <label className={styles.field}>
              <span>5.0 Records and Level 4 forms</span>
              <textarea name="records" defaultValue={draft?.recordsDescription} placeholder="List the blank forms, formats, or logbooks used by this procedure, including form numbers." rows={5} />
            </label>
            <label className={styles.field}>
              <span>6.0 Related documents</span>
              <textarea name="relatedDocuments" defaultValue={draft?.relatedDocuments} placeholder="List related procedures, work instructions, standards, specifications, or drawings." rows={5} />
            </label>
          </div>
        </section>

        <section className={styles.panel}>
          <div className={styles.panelHeading}>
            <div>
              <p className={styles.sectionNumber}>05</p>
              <h2>Compliance note</h2>
            </div>
            <p>Reference the standard clauses addressed by this procedure.</p>
          </div>
          <div className={styles.complianceRow}>
            <select name="standard" defaultValue={draft?.complianceStandard ?? ''}>
              <option value="">Select applicable standard...</option>
              {[...standards, ...(draft?.complianceStandard && !standards.includes(draft.complianceStandard) ? [draft.complianceStandard] : [])]
                .map((standard) => <option key={standard}>{standard}</option>)}
            </select>
            <input name="clause" defaultValue={draft?.complianceClause} placeholder="Clause number, e.g. 8.4" />
            <input name="complianceNote" defaultValue={draft?.complianceNote} placeholder="What requirement does this procedure fulfill?" />
          </div>
        </section>

        <section className={styles.panel}>
          <div className={styles.panelHeading}>
            <div>
              <p className={styles.sectionNumber}>06</p>
              <h2>Revision history</h2>
            </div>
            <p>Each approved issue or revision must explain what changed. The row is recorded against the issue / revision above.</p>
          </div>
          <div className={styles.revisionRow}>
            <input name="historyPage" defaultValue={draft?.revisionPageNumber} placeholder="Page #" />
            <input name="historyDescription" defaultValue={draft?.revisionDescription} placeholder="Change description" />
          </div>
        </section>

        <footer className={styles.formFooter}>
          <p>Saving keeps this document in {draft?.status === 'RETURNED_FOR_CORRECTION' ? 'Returned for correction' : 'Draft'}. Submitting sends it to the Reviewed By person, then to Approved By.</p>
          <div className={styles.actions}>
            <Link className={styles.secondaryButton} href={draft ? `/documents/${draft.documentId}` : '/documents'}>Cancel</Link>
            <button type="submit" className={styles.secondaryButton} disabled={saving}>{saving ? 'Saving...' : editing ? 'Save changes' : 'Save draft'}</button>
            <button type="submit" data-action="submit-review" className={styles.primaryButton} disabled={saving}>{editing ? 'Save and submit for review' : 'Submit for review'}</button>
          </div>
        </footer>
      </form>
    </main>
  );
}
