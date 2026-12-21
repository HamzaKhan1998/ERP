'use client';

import { useState } from 'react';
import styles from './password.module.css';
import {
  API_BASE_URL,
  landingPathFor,
  safeNextPath,
  signOut,
  storeSession,
  useCurrentUser,
  useIsClient,
  useQueryParam,
  useStoredUser,
} from '../../lib/session';

const MIN_LENGTH = 12;

/**
 * Change your own password. Accounts created with a shared password (the demo seed) land here
 * after signing in and cannot use the rest of the app until they choose their own.
 */
export default function ChangePasswordPage() {
  const isClient = useIsClient();
  const stored = useStoredUser();
  const user = useCurrentUser();
  const next = safeNextPath(useQueryParam('next'));
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const currentPassword = String(form.get('currentPassword') ?? '');
    const newPassword = String(form.get('newPassword') ?? '');
    const confirmPassword = String(form.get('confirmPassword') ?? '');

    if (newPassword.trim().length < MIN_LENGTH) return setMessage(`The new password must be at least ${MIN_LENGTH} characters long.`);
    if (newPassword !== confirmPassword) return setMessage('The new password and its confirmation do not match.');
    if (newPassword === currentPassword) return setMessage('The new password must be different from your current password.');

    setSaving(true);
    setMessage(null);
    try {
      const response = await fetch(`${API_BASE_URL}/auth/change-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setMessage(typeof body.message === 'string' ? body.message : 'Your password could not be changed.');
        return;
      }
      // The change ends every session of the account; this browser continues with a new one.
      storeSession(body);
      window.location.assign(next ?? landingPathFor(body.user));
    } catch {
      setMessage('The server could not be reached. Try again.');
    } finally {
      setSaving(false);
    }
  }

  if (!isClient) return null;
  if (!stored) {
    return (
      <main className={styles.page}>
        <section className={styles.card}>
          <h1>Change password</h1>
          <p className={styles.intro}>Sign in first to change your password.</p>
        </section>
      </main>
    );
  }

  const required = Boolean(user?.mustChangePassword);

  return (
    <main className={styles.page}>
      <section className={styles.card}>
        <p className={styles.eyebrow}>Your account</p>
        <h1>{required ? 'Choose your own password' : 'Change password'}</h1>
        {required ? (
          <p className={styles.notice} role="status">
            Your account was set up with a password that other people know. Choose a new one to continue.
          </p>
        ) : (
          <p className={styles.intro}>Changing your password signs you out on every other device.</p>
        )}

        <form className={styles.form} onSubmit={handleSubmit}>
          <label>
            <span>Current password</span>
            <input type="password" name="currentPassword" autoComplete="current-password" required />
          </label>
          <label>
            <span>New password</span>
            <input type="password" name="newPassword" autoComplete="new-password" minLength={MIN_LENGTH} required aria-describedby="password-rules" />
          </label>
          <label>
            <span>Confirm new password</span>
            <input type="password" name="confirmPassword" autoComplete="new-password" minLength={MIN_LENGTH} required />
          </label>
          <p id="password-rules" className={styles.rules}>
            At least {MIN_LENGTH} characters, different from your current password. A few unrelated words make a strong, memorable password.
          </p>
          {message && <p className={styles.error} role="alert">{message}</p>}
          <button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Change password'}</button>
        </form>

        {!required && (
          <div className={styles.devices}>
            <h2>Signed in somewhere else?</h2>
            <p>Sign out of every browser and device where your account is signed in, this one included.</p>
            <button type="button" className={styles.secondary} onClick={() => void signOut(true)}>
              Sign out everywhere
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
