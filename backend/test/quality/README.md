# Audits, findings, and CAPA: API edge-case tests

About 370 checks covering sign-in and Platform Admin refusal, cross-company isolation, every role and
state transition, validation (blank text, length limits, impossible dates), parallel requests (double
clicks, numbering), evidence uploads, notifications, and the audit log.

**Run only against a throwaway database.** The fixtures add a second company (`globex`) and extra
Acme accounts, and the tests create audits, findings, and CAPAs.

1. Point `backend/.env` `DATABASE_URL` at an empty database, add `SEED_SKIP_PASSWORD_CHANGE=true` (so the
   seeded accounts keep `SEED_PASSWORD`), apply migrations, and seed:
   `npx prisma migrate deploy && npm run db:seed`
2. Start the backend (`npm run start`).
3. From `backend/`:
   ```bash
   QUALITY_TEST_DB=1 SEED_PASSWORD=<your seed password> node test/quality/fixtures.mjs
   QUALITY_TEST_DB=1 SEED_PASSWORD=<your seed password> node test/quality/quality-api.mjs
   ```
   (PowerShell: `$env:QUALITY_TEST_DB=1; $env:SEED_PASSWORD='<your seed password>'; node test/quality/fixtures.mjs; node test/quality/quality-api.mjs`)

The suite expects a freshly seeded database (reference numbers start at 001); reset it before re-running.

The same suite runs on every pull request in GitHub Actions (`.github/workflows/ci.yml`).
