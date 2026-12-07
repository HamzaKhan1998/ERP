'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import styles from '../../../forms.module.css';
import { APPROVAL_LABELS, FormTemplate, getTemplate } from '../../../forms-client';
import { TemplateBuilder } from '../../template-builder';

export default function EditTemplatePage() {
  const { id } = useParams<{ id: string }>();
  const [template, setTemplate] = useState<FormTemplate | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getTemplate(id).then(setTemplate).catch((reason) => setError(reason instanceof Error ? reason.message : 'Template could not be loaded'));
  }, [id]);

  if (error) return <main className={styles.page}><p className={styles.notice}>{error}</p></main>;
  if (!template) return <main className={styles.page}><p className={styles.notice}>Loading template...</p></main>;
  if (template.approvalStatus === 'APPROVED' || template.approvalStatus === 'PENDING_APPROVAL') {
    return (
      <main className={styles.page}>
        <p className={styles.notice}>{template.controlNumber} is {APPROVAL_LABELS[template.approvalStatus].toLowerCase()}, so it cannot be edited now.</p>
        <Link className={styles.secondaryButton} href={`/forms/${template.id}`}>Back to the form</Link>
      </main>
    );
  }
  return <TemplateBuilder key={template.id} template={template} />;
}
