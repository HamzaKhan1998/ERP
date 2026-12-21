# Security tests

132 checks against a running backend and frontend: sign-in throttling and lockout, constant-time
login, sign-in audit events, session cookies (HttpOnly, CSRF, expiry, sign-out, nonce-based CSP),
company isolation on every endpoint, role checks,
CORS, security headers, injection, file upload and download handling, access to the audit log,
case-insensitive emails, the forced password change and sign-out of other sessions, and a scan of
every read endpoint for secrets, storage paths, and whole user rows.

**Run only against a throwaway database.** The tests add data and lock accounts.

1. Point `backend/.env` at an empty database, apply migrations, and seed with a `SEED_PASSWORD` and
   `SEED_SKIP_PASSWORD_CHANGE=true` (otherwise the seeded accounts must change their password first).
2. Start the backend with `TRUST_PROXY=1` (the tests simulate attackers from different addresses)
   and the frontend on port 3001.
3. From `backend/`:
   ```bash
   QUALITY_TEST_DB=1 SEED_PASSWORD=<your seed password> node test/quality/fixtures.mjs
   QUALITY_TEST_DB=1 SEED_PASSWORD=<your seed password> node test/security/security-api.mjs
   ```

Restart the backend before re-running: failed sign-in counts for addresses are kept in memory.

The same suite runs on every pull request in GitHub Actions (`.github/workflows/ci.yml`).

Sessions are carried between requests as `"<session cookie>|<CSRF token>"`: the cookie from the
sign-in response's `Set-Cookie` header goes in a `Cookie` header, and the CSRF token from its body in
`X-CSRF-Token`, as the browser app does.
