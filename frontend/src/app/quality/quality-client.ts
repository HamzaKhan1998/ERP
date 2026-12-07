import { API_BASE_URL, SessionUser, getToken } from '../lib/session';

// ---- Shapes returned by the audits, findings, and CAPA endpoints ----

export interface Person { id: string; name: string; email: string; designation: string | null }

export type AuditType = 'INTERNAL' | 'EXTERNAL' | 'SUPPLIER' | 'CUSTOMER';
export type AuditStatus = 'PLANNED' | 'IN_PROGRESS' | 'REPORTED' | 'CLOSED' | 'CANCELLED';
export type ChecklistResult = 'CONFORMS' | 'NONCONFORMITY' | 'OBSERVATION' | 'NOT_APPLICABLE';
export type FindingSource = 'AUDIT' | 'NONCONFORMANCE' | 'CUSTOMER_COMPLAINT' | 'SUPPLIER_ISSUE';
export type FindingSeverity = 'MAJOR' | 'MINOR' | 'OBSERVATION';
export type FindingStatus = 'OPEN' | 'CAPA_IN_PROGRESS' | 'CLOSED';
export type CapaStatus = 'OPEN' | 'PENDING_VERIFICATION' | 'CLOSED';
export type CapaActionType = 'CORRECTION' | 'CORRECTIVE' | 'PREVENTIVE';

export interface ChecklistItem { id: string; sortOrder: number; clause: string | null; requirement: string; result: ChecklistResult | null; notes: string | null }

export interface FindingSummary {
  id: string; reference: string; title: string; severity: FindingSeverity; status: FindingStatus; checklistItemId: string | null;
  capa: { id: string; reference: string; status: CapaStatus; dueDate: string } | null;
}

export interface AuditListItem {
  id: string; reference: string; title: string; type: AuditType; status: AuditStatus; auditee: string;
  plannedStart: string; plannedEnd: string | null; leadAuditor: Person;
  team: Array<{ user: Person }>; _count: { checklist: number };
  findings: Array<{ id: string; status: FindingStatus; severity: FindingSeverity }>;
}

export interface AuditDetail extends Omit<AuditListItem, '_count' | 'findings'> {
  scope: string; criteria: string | null; leadAuditorId: string; createdBy: Person | null;
  startedAt: string | null; reportIssuedAt: string | null; conclusion: string | null;
  closedAt: string | null; cancelledAt: string | null; cancelReason: string | null; createdAt: string;
  checklist: ChecklistItem[]; findings: FindingSummary[];
}

export interface CapaAction {
  id: string; type: CapaActionType; description: string; owner: Person; ownerId: string;
  dueDate: string; completedAt: string | null; completionNote: string | null;
}

export interface Capa {
  id: string; reference: string; status: CapaStatus; dueDate: string; openedAt: string;
  owner: Person; ownerId: string; verifier: Person; verifierId: string; openedBy: Person;
  containment: string | null; rootCauseMethod: string | null; rootCause: string | null;
  submittedAt: string | null; verifiedAt: string | null; effectivenessNote: string | null; closedAt: string | null;
  actions: CapaAction[];
}

export interface FindingListItem {
  id: string; reference: string; source: FindingSource; severity: FindingSeverity; status: FindingStatus;
  title: string; externalParty: string | null; raisedAt: string; closedAt: string | null;
  raisedBy: Person; audit: { id: string; reference: string } | null;
  capa: { id: string; reference: string; status: CapaStatus; dueDate: string; owner: Person; actions: Array<{ id: string; completedAt: string | null; dueDate: string }> } | null;
}

export interface FindingDetail extends Omit<FindingListItem, 'capa' | 'audit'> {
  description: string; evidence: string | null; productOrProcess: string | null; closureNote: string | null;
  audit: { id: string; reference: string; title: string; status: AuditStatus } | null;
  checklistItem: { id: string; clause: string | null; requirement: string } | null;
  document: { id: string; controlNumber: string; title: string } | null;
  files: Array<{ id: string; originalName: string; mimeType: string; sizeBytes: number; createdAt: string }>;
  capa: Capa | null;
  permissions: {
    openCapa: boolean; closeWithoutCapa: boolean; editCapa: boolean; changeDueDate: boolean; reassign: boolean;
    completeActionIds: string[]; verify: boolean;
  };
}

export interface MyQualityWork {
  actions: Array<{ id: string; description: string; dueDate: string; capa: { id: string; reference: string; findingId: string; finding: { reference: string; title: string } } }>;
  owned: Array<{ id: string; reference: string; findingId: string; dueDate: string; finding: { reference: string; title: string } }>;
  toVerify: Array<{ id: string; reference: string; findingId: string; finding: { reference: string; title: string } }>;
  audits: Array<{ id: string; reference: string; title: string; status: AuditStatus; plannedStart: string; leadAuditorId: string }>;
  awaitingDecision: Array<{ id: string; reference: string; title: string; severity: FindingSeverity; raisedAt: string }>;
}

// ---- Labels ----

export const AUDIT_TYPE_LABEL: Record<AuditType, string> = { INTERNAL: 'Internal', EXTERNAL: 'External (certification)', SUPPLIER: 'Supplier', CUSTOMER: 'Customer' };
export const AUDIT_STATUS_LABEL: Record<AuditStatus, string> = { PLANNED: 'Planned', IN_PROGRESS: 'In progress', REPORTED: 'Report issued', CLOSED: 'Closed', CANCELLED: 'Cancelled' };
export const RESULT_LABEL: Record<ChecklistResult, string> = { CONFORMS: 'Conforms', NONCONFORMITY: 'Nonconformity', OBSERVATION: 'Observation', NOT_APPLICABLE: 'Not applicable' };
export const SOURCE_LABEL: Record<FindingSource, string> = { AUDIT: 'Audit finding', NONCONFORMANCE: 'Nonconformance', CUSTOMER_COMPLAINT: 'Customer complaint', SUPPLIER_ISSUE: 'Supplier issue' };
export const SEVERITY_LABEL: Record<FindingSeverity, string> = { MAJOR: 'Major', MINOR: 'Minor', OBSERVATION: 'Observation' };
export const FINDING_STATUS_LABEL: Record<FindingStatus, string> = { OPEN: 'Open', CAPA_IN_PROGRESS: 'CAPA in progress', CLOSED: 'Closed' };
export const CAPA_STATUS_LABEL: Record<CapaStatus, string> = { OPEN: 'Open', PENDING_VERIFICATION: 'Awaiting verification', CLOSED: 'Closed' };
export const ACTION_TYPE_LABEL: Record<CapaActionType, string> = { CORRECTION: 'Correction', CORRECTIVE: 'Corrective action', PREVENTIVE: 'Preventive action' };

/** Same rule as the backend: Tenant Admins and the Management Representative plan audits and open CAPAs. */
export function isQualityLead(user: SessionUser | null) {
  return Boolean(user && user.scope === 'TENANT_USER' && (user.isTenantAdmin || user.designation === 'Management Representative'));
}

export function formatDate(value: string | null | undefined) {
  return value ? new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
}

/** True if the date is before today. */
export function isOverdue(value: string | null | undefined) {
  if (!value) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return new Date(value) < today;
}

/** Same limits as the API: short single-line fields and long free text. */
export const SHORT_TEXT = 200;
export const LONG_TEXT = 10_000;

export function todayPlus(days: number) {
  const date = new Date(Date.now() + days * 86_400_000);
  return date.toISOString().slice(0, 10);
}

// ---- Requests ----

export async function qualityRequest<T>(path: string, method: 'POST' | 'PUT' = 'POST', body?: unknown): Promise<T> {
  const token = getToken();
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body ?? {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = Array.isArray(data.message) ? data.message.join('; ') : data.message;
    throw new Error(typeof message === 'string' ? message : `Request failed (${response.status})`);
  }
  return data as T;
}

export async function uploadFindingEvidence(findingId: string, file: File) {
  const token = getToken();
  const form = new FormData();
  form.append('file', file);
  const response = await fetch(`${API_BASE_URL}/files/findings/${findingId}`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof data.message === 'string' ? data.message : 'Upload failed');
  return data;
}

/** Downloads an attachment with the session token and saves it under its original name. */
export async function downloadFile(fileId: string, name: string) {
  const token = getToken();
  const response = await fetch(`${API_BASE_URL}/files/${fileId}/download`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!response.ok) throw new Error('Download failed');
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export const errorMessage = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);
