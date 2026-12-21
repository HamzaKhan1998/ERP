import { API_BASE_URL, storeSession } from '../lib/session';

export async function loginTenant(data: {
  subdomain: string;
  email: string;
  password: string;
}) {
  return sendLogin('/auth/tenant/login', data);
}

export async function loginPlatform(data: { email: string; password: string }) {
  return sendLogin('/auth/platform/login', data);
}

async function sendLogin(path: string, data: Record<string, string>) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    // The API answers with an HttpOnly session cookie, which the browser keeps only with this.
    credentials: 'include',
  });

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(body.message || 'Unable to sign in');
  }

  storeSession(body);
  return body;
}
