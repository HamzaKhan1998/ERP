import { useEffect, useState } from 'react';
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

export type Loadable<T> = { state: 'loading' } | { state: 'ready'; data: T } | { state: 'error'; message: string };

/** Loads `path` once when the component mounts (and again if `path` changes). */
export function useApiGet<T>(path: string): Loadable<T> {
  const [result, setResult] = useState<{ path: string; value: Loadable<T> } | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiGet<T>(path)
      .then((data) => { if (!cancelled) setResult({ path, value: { state: 'ready', data } }); })
      .catch((error) => {
        if (!cancelled) setResult({ path, value: { state: 'error', message: error instanceof Error ? error.message : 'Could not load' } });
      });
    return () => { cancelled = true; };
  }, [path]);

  return result && result.path === path ? result.value : { state: 'loading' };
}

/** A person from GET /directory/people. */
export interface DirectoryPerson {
  id: string;
  name: string;
  email: string;
  designation: string | null;
  department: string | null;
  status: 'ACTIVE' | 'INVITED' | 'SUSPENDED';
}

/** A document from GET /documents (fields used by pickers). */
export interface DocumentChoice {
  id: string;
  title: string;
  controlNumber: string;
  level: string;
  status: string;
  versions: Array<{ versionLabel: string }>;
}

const statusLabel = (status: string) => status.charAt(0) + status.slice(1).toLowerCase().replaceAll('_', ' ');

/** Picker option for a controlled document: "QSP-PR-001 · Title", with level, status, and version. */
export function documentOption(document: DocumentChoice) {
  return {
    value: document.id,
    label: `${document.controlNumber} · ${document.title}`,
    description: [document.level.replace('_', ' '), statusLabel(document.status), document.versions[0]?.versionLabel].filter(Boolean).join(' · '),
  };
}
