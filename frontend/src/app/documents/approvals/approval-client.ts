const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

export interface ApprovalAssignment {
  id: string;
  /** REVIEWED_BY: waiting for this user's review sign-off. APPROVED_BY: waiting for final approval. */
  type: 'REVIEWED_BY' | 'APPROVED_BY';
  version: {
    id: string;
    versionLabel: string;
    revisionNumber: number;
    purpose: string | null;
    procedureContent: string | null;
    document: {
      id: string;
      title: string;
      controlNumber: string;
      status: string;
      tenant: { name: string; slug: string };
    };
    assignments: Array<{
      type: string;
      user: { name: string; email: string; designation: string | null };
    }>;
    complianceRefs: Array<{ standard: string; edition: string | null; clause: string }>;
    approvals: Array<{
      stage: 'REVIEW' | 'APPROVAL';
      decision: 'APPROVED' | 'RETURNED_FOR_CORRECTION';
      comment: string | null;
      decidedAt: string;
      user: { name: string };
    }>;
  };
}

/** A Level 4 form revision waiting for this user's approval. */
export interface FormApproval {
  id: string;
  versionId: string;
  submittedAt: string;
  submittedBy: { name: string; email: string } | null;
  version: {
    id: string;
    revisionNumber: number;
    template: {
      id: string;
      title: string;
      controlNumber: string;
      description: string | null;
      document: { controlNumber: string; title: string } | null;
    };
    fields: Array<{ id: string; label: string; type: string; required: boolean; optionsJson: unknown }>;
  };
}

export async function fetchFormApprovals(): Promise<FormApproval[]> {
  return request('/forms/approvals');
}

export async function recordFormDecision(
  versionId: string,
  decision: 'APPROVED' | 'RETURNED_FOR_CORRECTION',
  comment?: string,
) {
  return request(`/forms/versions/${versionId}/decision`, {
    method: 'POST',
    body: JSON.stringify({ decision, comment }),
  });
}

export async function fetchApprovalQueue(): Promise<ApprovalAssignment[]> {
  return request('/documents/approvals');
}

export async function recordApprovalDecision(
  versionId: string,
  decision: 'APPROVED' | 'RETURNED_FOR_CORRECTION',
  comment?: string,
) {
  return request(`/documents/versions/${versionId}/decision`, {
    method: 'POST',
    body: JSON.stringify({ decision, comment }),
  });
}

async function request(path: string, options: RequestInit = {}) {
  const token = window.localStorage.getItem('erp_access_token');
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(body.message || 'The approval request could not be completed');
  }

  return body;
}
