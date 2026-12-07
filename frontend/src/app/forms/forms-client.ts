const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

export interface FormField {
  id: string;
  fieldKey: string;
  label: string;
  type: 'TEXT' | 'TEXTAREA' | 'NUMBER' | 'DATE' | 'SELECT' | 'CHECKBOX' | 'FILE';
  required: boolean;
  optionsJson: unknown;
}

export type FormApprovalStatus = 'APPROVED' | 'NOT_SUBMITTED' | 'PENDING_APPROVAL' | 'RETURNED';

export interface FormVersionSummary {
  id: string;
  revisionNumber: number;
  status: string;
  effectiveDate: string | null;
  fields: FormField[];
  approvals: Array<{
    decision: string | null;
    comment: string | null;
    decidedAt: string | null;
    submittedAt: string | null;
    reviewedBy: { id: string; name: string; email: string } | null;
    submittedBy: { id: string; name: string } | null;
  }>;
}

export interface FormTemplate {
  id: string;
  title: string;
  controlNumber: string;
  description: string | null;
  documentId: string | null;
  /** The current revision's fields, or the latest draft's until a revision is approved. */
  fields: FormField[];
  approvalStatus: FormApprovalStatus;
  /** The approved revision records are completed against; null until one is approved. */
  currentVersion: FormVersionSummary | null;
  latestVersion: FormVersionSummary | null;
}

export interface TemplateFieldInput { fieldKey: string; label: string; type: FormField['type']; required: boolean; options?: string[] }

export interface TemplateInput { title: string; controlNumber: string; description?: string; documentId?: string; fields: TemplateFieldInput[] }

export const APPROVAL_LABELS: Record<FormApprovalStatus, string> = {
  APPROVED: 'Approved',
  NOT_SUBMITTED: 'Draft, not submitted',
  PENDING_APPROVAL: 'Awaiting approval',
  RETURNED: 'Returned for correction',
};

export interface QualityRecord {
  id: string;
  status: string;
  values: Record<string, unknown>;
  createdAt: string;
  template: { title: string; controlNumber: string };
  completedBy: { name: string; email: string };
}

export async function listTemplates(): Promise<FormTemplate[]> {
  return request('/forms/templates');
}

export async function getTemplate(id: string): Promise<FormTemplate> {
  return request(`/forms/templates/${id}`);
}

export async function createTemplate(data: TemplateInput & { approverId?: string }): Promise<FormTemplate> {
  return request('/forms/templates', { method: 'POST', body: JSON.stringify(data) });
}

/** Saves changes to a template whose latest revision is a draft (not submitted, or returned). */
export async function updateTemplate(id: string, data: TemplateInput): Promise<FormTemplate> {
  return request(`/forms/templates/${id}`, { method: 'PUT', body: JSON.stringify(data) });
}

/** Sends the latest draft revision to an approver. */
export async function submitTemplate(id: string, approverId: string): Promise<FormTemplate> {
  return request(`/forms/templates/${id}/submit`, { method: 'POST', body: JSON.stringify({ approverId }) });
}

export async function listRecords(): Promise<QualityRecord[]> {
  return request('/forms/records');
}

export async function createRecord(data: { templateId: string; values: Record<string, unknown> }) {
  return request('/forms/records', { method: 'POST', body: JSON.stringify(data) });
}

export async function uploadRecordFile(recordId: string, file: File) {
  const token = window.localStorage.getItem('erp_access_token');
  const form = new FormData();
  form.append('file', file);
  const response = await fetch(`${API_BASE_URL}/files/records/${recordId}`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.message || 'Record file upload failed');
  return body;
}

async function request(path: string, options: RequestInit = {}) {
  const token = window.localStorage.getItem('erp_access_token');
  const response = await fetch(`${API_BASE_URL}${path}`, { ...options, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.message || 'Form operation failed');
  return body;
}
