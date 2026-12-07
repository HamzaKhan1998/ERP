'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { ProcedureDraft, ProcedureForm } from '../../procedure-form';
import { DocumentDetail, getDocument } from '../../../documents-client';
import styles from '../../procedure-form.module.css';

const EDITABLE = ['DRAFT', 'RETURNED_FOR_CORRECTION'];

/** The edit form's values from a document's latest (unapproved) version. */
function toDraft(document: DocumentDetail): ProcedureDraft | null {
  const version = document.versions[0];
  if (!version || !EDITABLE.includes(document.status) || version.status !== 'DRAFT') return null;
  const person = (type: string) => {
    const user = version.assignments.find((item) => item.type === type)?.user;
    return user ? { email: user.email, designation: user.designation } : null;
  };
  const reference = version.complianceRefs[0];
  const history = version.revisionHistory[0];
  const lastReturn = document.status === 'RETURNED_FOR_CORRECTION'
    ? version.approvals.find((approval) => approval.decision === 'RETURNED_FOR_CORRECTION')
    : undefined;
  return {
    documentId: document.id,
    versionId: version.id,
    status: document.status,
    isRevision: document.versions.length > 1,
    title: document.title,
    controlNumber: document.controlNumber,
    versionLabel: version.versionLabel,
    effectiveDate: version.effectiveDate ? version.effectiveDate.slice(0, 10) : '',
    reviewIntervalYears: version.reviewIntervalYears,
    preparedBy: person('PREPARED_BY'),
    reviewedBy: person('REVIEWED_BY'),
    approvedBy: person('APPROVED_BY'),
    purpose: version.purpose ?? '',
    scope: version.scope ?? '',
    responsibilities: version.responsibilities ?? '',
    procedureContent: version.procedureContent ?? '',
    recordsDescription: version.recordsDescription ?? '',
    relatedDocuments: version.relatedDocuments ?? '',
    complianceStandard: reference?.standard ?? '',
    complianceClause: reference?.clause ?? '',
    complianceNote: version.complianceNote ?? '',
    revisionPageNumber: history?.pageNumber ?? '',
    revisionDescription: history?.changeDescription ?? '',
    returned: lastReturn
      ? { by: lastReturn.user.name, step: lastReturn.stage === 'REVIEW' ? 'review' : 'approval', comment: lastReturn.comment }
      : null,
  };
}

export default function EditProcedurePage() {
  const { id } = useParams<{ id: string }>();
  const [document, setDocument] = useState<DocumentDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getDocument(id).then(setDocument).catch((reason) => setError(reason instanceof Error ? reason.message : 'Document could not be loaded'));
  }, [id]);

  if (error) return <main className={styles.page}><p className={styles.notice}>{error}</p></main>;
  if (!document) return <main className={styles.page}><p className={styles.notice}>Loading document...</p></main>;

  const draft = toDraft(document);
  if (!draft) {
    return (
      <main className={styles.page}>
        <p className={styles.notice}>
          {document.controlNumber} is {document.status.replaceAll('_', ' ').toLowerCase()}, so it cannot be edited. Only a draft or a document returned for correction can change.
        </p>
        <Link className={styles.secondaryButton} href={`/documents/${document.id}`}>Back to the document</Link>
      </main>
    );
  }
  return <ProcedureForm key={document.id} draft={draft} />;
}
