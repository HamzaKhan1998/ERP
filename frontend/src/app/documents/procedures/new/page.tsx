'use client';

import { useMemo, useState } from 'react';
import styles from './procedure-form.module.css';
import { createProcedure, submitProcedure, uploadProcedureFile } from './procedure-client';
import { SearchSelect, SearchSelectOption } from '../../../components/search-select';
import { DirectoryPerson, Loadable, useApiGet } from '../../../lib/api';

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

/**
 * One step of the approval chain: a designation filter (people with that designation
 * are suggested first) and a picker for the person. The person's email is submitted
 * under `name`. Falls back to an email field if the directory cannot be loaded.
 */
function ApprovalRolePicker({ step, role, name, defaultDesignation, people }: {
  step: string;
  role: string;
  name: string;
  defaultDesignation: string;
  people: Loadable<DirectoryPerson[]>;
}) {
  const [designation, setDesignation] = useState(defaultDesignation);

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
        <input name={name} type="email" required placeholder="Person's email address" aria-label={`${step} email address`} />
      ) : (
        <SearchSelect
          name={name}
          label={`${step} person`}
          options={options}
          loading={people.state === 'loading'}
          required
          placeholder="Search by name, email, or designation"
          emptyText="No matching people in your company"
        />
      )}
    </div>
  );
}

export default function NewProcedurePage() {
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const people = useApiGet<DirectoryPerson[]>('/directory/people');

  async function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const submitForReview = submitter?.dataset.action === 'submit-review';
    setSavedMessage(null);
    setSaving(true);

    try {
      const created = await createProcedure({
        title: String(form.get('title')),
        controlNumber: String(form.get('controlNumber')),
        versionLabel: String(form.get('revision')),
        revisionNumber: 1,
        effectiveDate: String(form.get('effectiveDate') || ''),
        reviewIntervalYears: Number(String(form.get('reviewInterval') || '3').split(' ')[0]) || 3,
        preparedByEmail: String(form.get('preparedBy')),
        reviewedByEmail: String(form.get('reviewedBy')),
        approvedByEmail: String(form.get('approvedBy')),
        purpose: String(form.get('purpose') || ''),
        scope: String(form.get('scope') || ''),
        responsibilities: String(form.get('responsibilities') || ''),
        procedureContent: String(form.get('procedure') || ''),
        recordsDescription: String(form.get('records') || ''),
        relatedDocuments: String(form.get('relatedDocuments') || ''),
        complianceNote: String(form.get('complianceNote') || ''),
        complianceStandard: String(form.get('standard') || ''),
        complianceClause: String(form.get('clause') || ''),
        revisionPageNumber: String(form.get('historyPage') || ''),
        revisionDescription: String(form.get('historyDescription') || ''),
      });

      const files = form.getAll('attachments').filter((value): value is File => value instanceof File && value.size > 0);
      for (const file of files) {
        await uploadProcedureFile(created.id, created.versions[0].id, file);
      }

      if (submitForReview) {
        await submitProcedure(created.id);
        setSavedMessage('Procedure submitted for document-control review.');
      } else {
        setSavedMessage('Procedure draft saved to the database.');
      }
    } catch (error) {
      setSavedMessage(error instanceof Error ? error.message : 'The procedure could not be saved');
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Level 2 · Quality System Procedure</p>
          <h1>Create a controlled procedure</h1>
          <p className={styles.lede}>
            Build the procedure in a structured format, assign its approval chain,
            and route it through document control when ready.
          </p>
        </div>
        <div className={styles.headerMeta}>
          <span>Document status</span>
          <strong>Draft</strong>
          <small>Not yet visible as an approved document</small>
        </div>
      </header>

      {savedMessage && <div className={styles.toast} role="status">{savedMessage}</div>}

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
              <input name="title" placeholder="e.g. Supplier Evaluation and Control" required />
            </label>
            <label className={styles.field}>
              <span>Procedure control number</span>
              <input name="controlNumber" placeholder="QSP-PR-001" required />
            </label>
            <label className={styles.field}>
              <span>Issue / revision</span>
              <input name="revision" defaultValue="Issue 1" required />
            </label>
            <label className={styles.field}>
              <span>Review interval</span>
              <select name="reviewInterval" defaultValue="3 years">
                <option>3 years</option>
                <option>5 years</option>
                <option>Custom tenant interval</option>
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
              <input type="date" name="effectiveDate" />
            </label>
          </div>
        </section>

        <section className={styles.panel}>
          <div className={styles.panelHeading}>
            <div>
              <p className={styles.sectionNumber}>07</p>
              <h2>Supporting files</h2>
            </div>
            <p>Attach supporting PDFs, drawings, specifications, or images to this procedure version.</p>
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
            <p>The tenant&apos;s organizational designation is separate from system permissions.</p>
          </div>
          <div className={styles.approvalGrid}>
            <ApprovalRolePicker step="Prepared By" role="Process owner" name="preparedBy" defaultDesignation="Departmental Head" people={people} />
            <ApprovalRolePicker step="Reviewed By" role="Management review" name="reviewedBy" defaultDesignation="Management Representative" people={people} />
            <ApprovalRolePicker step="Approved By" role="Final authority" name="approvedBy" defaultDesignation="CEO / Managing Director" people={people} />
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
              <textarea name="purpose" placeholder="Why does this procedure exist? What requirement or process does it address?" rows={4} required />
            </label>
            <label className={styles.field}>
              <span>2.0 Scope</span>
              <textarea name="scope" placeholder="Define the departments, activities, products, or locations covered by this procedure." rows={4} required />
            </label>
            <label className={styles.field}>
              <span>3.0 Responsibilities</span>
              <textarea name="responsibilities" placeholder="Describe responsibilities by designation or department." rows={5} required />
            </label>
            <label className={styles.field}>
              <span>4.0 Procedure</span>
              <textarea name="procedure" placeholder="Describe the process steps, controls, inputs, outputs, and required evidence." rows={10} required />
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
              <textarea name="records" placeholder="List the blank forms, formats, or logbooks used by this procedure, including form numbers." rows={5} />
            </label>
            <label className={styles.field}>
              <span>6.0 Related documents</span>
              <textarea name="relatedDocuments" placeholder="List related procedures, work instructions, standards, specifications, or drawings." rows={5} />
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
            <select name="standard" defaultValue="">
              <option value="">Select applicable standard...</option>
              {standards.map((standard) => <option key={standard}>{standard}</option>)}
            </select>
            <input name="clause" placeholder="Clause number, e.g. 8.4" />
            <input name="complianceNote" placeholder="What requirement does this procedure fulfill?" />
          </div>
        </section>

        <section className={styles.panel}>
          <div className={styles.panelHeading}>
            <div>
              <p className={styles.sectionNumber}>06</p>
              <h2>Revision history</h2>
            </div>
            <p>Each approved issue or revision must explain what changed.</p>
          </div>
          <div className={styles.revisionRow}>
            <input name="historyPage" placeholder="Page #" />
            <input name="historyRevision" placeholder="Rev. #" />
            <input name="historyDescription" placeholder="Change description" />
          </div>
        </section>

        <footer className={styles.formFooter}>
          <p>Saving keeps this document in Draft. Submitting starts the document-control review.</p>
          <div className={styles.actions}>
            <button type="button" className={styles.secondaryButton} onClick={() => setSavedMessage('Draft changes discarded from this prototype form.')}>Cancel</button>
            <button type="submit" className={styles.secondaryButton} disabled={saving}>{saving ? 'Saving...' : 'Save draft'}</button>
            <button type="submit" data-action="submit-review" className={styles.primaryButton} disabled={saving}>Submit for review</button>
          </div>
        </footer>
      </form>
    </main>
  );
}
