import { API_BASE_URL, getToken } from './session';

/** Authenticated GET against the backend API. Throws with the server's message on failure. */
export async function apiGet<T>(path: string): Promise<T> {
  const token = getToken();
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(typeof body.message === 'string' ? body.message : `Request failed (${response.status})`);
  }
  return body as T;
}
