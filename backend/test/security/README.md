# Security tests

82 checks against a running backend and frontend: sign-in throttling and lockout, constant-time
login, sign-in audit events, company isolation on every endpoint, role checks, token tampering,
CORS, security headers, injection, file upload and download handling, and access to the audit log.

**Run only against a throwaway database.** The tests add data and lock accounts.

1. Point `backend/.env` at an empty database, apply migrations, and seed with a `SEED_PASSWORD`.
2. Start the backend with `TRUST_PROXY=1` (the tests simulate attackers from different addresses)
   and the frontend on port 3001.
3. From `backend/`:
   ```bash
   QUALITY_TEST_DB=1 SEED_PASSWORD=<your seed password> node test/quality/fixtures.mjs
   QUALITY_TEST_DB=1 SEED_PASSWORD=<your seed password> node test/security/security-api.mjs
   ```

Restart the backend before re-running: failed sign-in counts for addresses are kept in memory.
