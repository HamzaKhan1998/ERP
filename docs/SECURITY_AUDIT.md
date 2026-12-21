# Quality ERP security and OWASP audit

Audit date: 21 December 2026 · Last updated: 21 December 2026 (after batch 1, batch 2 part 1, and SEC-06)

> **Public version.** This repository is public, so this file gives full detail only for findings that are fixed. For findings still open, it names the issue, its severity, and the planned fix, but leaves out exact locations, evidence, and reproduction steps. Those details are kept in the private audit report. To report a security problem, contact the repository owner privately rather than opening a public issue.

## Summary

The audit found 18 issues: 2 critical, 4 high, 7 medium, and 5 low. Access control held up: all 56 live attack tests passed, including attempts by one company to reach another company's data on 18 endpoints, and attempts by lower roles to perform admin actions.

Current status, after [PR #13](https://github.com/HamzaKhan1998/ERP/pull/13) (batch 1), [PR #15](https://github.com/HamzaKhan1998/ERP/pull/15) (batch 2, part 1), and [PR #16](https://github.com/HamzaKhan1998/ERP/pull/16) (SEC-06):

| Status | Count | Findings |
| --- | --- | --- |
| Fixed | 14 | SEC-01, SEC-02, SEC-03, SEC-04, SEC-06, SEC-07, SEC-08, SEC-09, SEC-11, SEC-14, SEC-15, SEC-16, SEC-17, SEC-18 |
| In progress | 2 | SEC-12, SEC-13 (first part fixed, rest planned) |
| Open | 2 | SEC-05, SEC-10 |

- **Both critical issues are fixed:** the frontend now reports no known vulnerabilities, and the backend's production dependencies are patched. Three high advisories remain in Prisma's command-line tooling, which runs only at build time; npm's only offered fix is a breaking downgrade, so they are accepted until Prisma ships a fix.
- **Not yet ready for real customers:** batch 2 (below) must be done before a first client signs in.

`backend/test/security/` holds 132 checks that rerun the attacks behind every fixed finding, plus the isolation, role, token, injection, and file tests that passed. See its README; run it only against a throwaway database. It also runs on every pull request in GitHub Actions.

## Scope and method

The audit covered the whole repository at commit `a47f3df` (main, after PR #12): the NestJS backend, the Next.js frontend, the database schema, the seed script, and the git history.

- **Code review:** authentication and token handling; every guard; every database query for a missing company filter; member, platform-admin, document, form, file, notification, training, audit-log, directory, and quality modules; raw SQL; file upload and download; error handling; frontend token storage and HTML rendering; configuration.
- **Live attack tests:** a fresh local instance with two companies, seven user roles, and real data: a published procedure, change request, form template, evidence file, finding, notification, and training task. A script ran 56 pass/fail attacks plus measured observations (timing, headers, CORS). The 371-check audit and CAPA suite in `backend/test/quality/` covers that module separately.
- **Dependencies:** `npm audit` on the production dependencies of both apps.
- **Secrets:** search of `.gitignore` rules and every commit for keys, passwords, and environment files.
- **Standards:** [OWASP Top 10:2025](https://top10.owasp.org/2025/) and [OWASP API Security Top 10:2023](https://api-security.owasp.org/editions/2023/en/0x11-t10/).

Not covered: a deployed environment (none exists yet), network and host hardening, denial-of-service load testing, and third-party penetration testing.

## Fixed findings

| ID | Severity | Finding | OWASP | What was found | How it was fixed |
| --- | --- | --- | --- | --- | --- |
| SEC-01 | Critical | Next.js 16.3.1 had published critical vulnerabilities, including unauthenticated remote code execution | A03, API8 | `npm audit`: 19 advisories in `next`, e.g. [GHSA-2xp9-vwfh-vxw4](https://github.com/advisories/GHSA-2xp9-vwfh-vxw4), [GHSA-673q-mjm6-r5xr](https://github.com/advisories/GHSA-673q-mjm6-r5xr) | `next` and `eslint-config-next` pinned to 16.5.3; `npm audit` reports 0 vulnerabilities |
| SEC-02 | Critical | Backend dependencies carried 2 critical and 9 high advisories (`proxy-addr`, `cross-spawn`, `multer`, `body-parser`, `fast-uri`) | A03, API4 | `npm audit --omit=dev`: 13 vulnerable packages | `npm audit fix`; `@nestjs/platform-express` 11.2.14 (multer 2.5.0); Prisma 7.10.1. Three build-time Prisma tooling advisories accepted (see Summary) |
| SEC-03 | High | No protection against password guessing | A07, API2, API4 | 30 wrong passwords for one account in 6.8 seconds, then the correct password was accepted | Account locks for 15 minutes after 5 wrong passwords, wherever they come from; one address is slowed after 5 failures for an email and blocked after 30 across emails; blocked attempts get HTTP 429 |
| SEC-04 | High | Seeded demo accounts shared a default password published in this repository | A07, A02 | Every seeded account, including the Platform Admin, shared it | The seed refuses to run in production, needs a `SEED_PASSWORD` of 12+ characters, and refuses the old default; passwords removed from the readme; each seeded account must choose its own password at first sign-in, and the API refuses everything else until it does. Changing a password requires the current one (wrong guesses count towards the lockout) and signs out other sessions |
| SEC-06 | High | Login tokens lived in browser `localStorage` for 8 hours with no Content-Security-Policy, no sign-out on the server, and no revocation | A07, A02 | Any script injected into the page could read the token; a copied token worked until it expired | Sessions live on the server; the browser holds a random token in an `HttpOnly`, `SameSite=Strict` cookie (`Secure` and `__Host-` over HTTPS) that scripts cannot read, and only its hash is stored. Changes need a per-session CSRF token. Sign-out, "sign out everywhere", and password changes end sessions at once; sessions end after 8 hours or 2 idle hours. The frontend sends a nonce-based Content-Security-Policy, so only the app's own scripts run |
| SEC-07 | Medium | CORS reflected any origin and allowed credentials | A02, API8 | `https://evil.example` was echoed back in `access-control-allow-origin` | Only origins listed in `CORS_ORIGINS` are allowed; `*` and malformed entries are refused; the backend will not start in production without the setting |
| SEC-08 | Medium | No security headers; framework banners exposed | A02, API8 | No HSTS, CSP, frame protection, or `nosniff`; `X-Powered-By: Express` and `X-Powered-By: Next.js` | `helmet` on the API; Content-Security-Policy, `X-Frame-Options: DENY`, `nosniff`, Referrer-Policy, Permissions-Policy, and HSTS on the frontend; no `X-Powered-By` from either |
| SEC-09 | Medium | Every employee could read the company's whole audit log | A01, API5 | A plain employee read every entry | Audit log limited to Platform Admins, Tenant Admins, and the Management Representative; the link and home-page panel are hidden for others |
| SEC-11 | Medium | Accounts could be enumerated | A07, API2 | Sign-in took 219 ms for a real email and 4 ms for an unknown one; inviting an email used by another company said it already existed | Unknown emails are checked against a dummy hash, so both take the same time; the invite message no longer reveals other companies' users |
| SEC-14 | Low | API responses returned more fields than screens need | API3, A01 | Document and change-request responses embedded whole user rows; uploads returned the internal storage path and checksums | People are returned as name, email, and designation; uploads return only id, name, type, size, status, and date; storage paths and sign-in state are omitted from every query by default. A test scans 25+ read endpoints for leaks |
| SEC-15 | Low | Email addresses were case-sensitive, so `Bob@x.com` and `bob@x.com` could be two accounts | A07 | Emails stored and matched as typed | Emails are trimmed and lower-cased on every input; a migration lowers existing rows (stopping if two differ only by case) and a database check refuses mixed case |
| SEC-16 | Low | Without `JWT_SECRET`, a non-production instance accepted tokens signed with the published development secret | A04, A02 | A forged token was accepted locally | The published secret is refused everywhere; without `JWT_SECRET`, a random secret is generated for each run; production still requires 32+ characters |
| SEC-17 | Low | `npm run start:prod` pointed at a file the build never writes | A02 | Production start failed | Points to `dist/src/main` |
| SEC-18 | Low | No automated security checks | A03, A08, API9 | No CI, no dependency alerts | GitHub Actions on every pull request: builds, lint, unit tests, `npm audit` (fails on critical backend or high frontend advisories), and the security and audit/CAPA suites against a throwaway database; Dependabot weekly updates. Secret scanning and push protection are repository settings for the owner to switch on |

## Findings in progress

| ID | Severity | Finding | OWASP | Done | Still to do |
| --- | --- | --- | --- | --- | --- |
| SEC-12 | Medium | Security events were not logged or alerted | A09 | Successful, failed, and blocked sign-ins and lockouts are written to the audit log with address and user agent | Alert on bursts of failures |
| SEC-13 | Medium | Uploaded evidence files are not virus-scanned, and file content is not checked against its type | A08, A05 | Downloads are sent with `nosniff` and a sandbox policy, so a browser never runs them | Virus scanning; move files to object storage |

## Open findings

Details are kept in the private audit report until each is fixed.

| ID | Severity | Area | OWASP | Planned fix |
| --- | --- | --- | --- | --- |
| SEC-05 | High | A credential in the git history | A04, A02 | Rotate the credential (owner action) |
| SEC-10 | Medium | Platform Admin access to company data | A01 | Support access that a Tenant Admin grants for a set time, visible to the customer; company-filtered audit log |

## OWASP coverage

At the time of the audit, seven of the ten OWASP Top 10:2025 categories had at least one finding; Injection, Insecure Design, and Mishandling of Exceptional Conditions had none.

### OWASP Top 10:2025

| Category | Findings | Status |
| --- | --- | --- |
| A01 Broken Access Control | SEC-09, SEC-10, SEC-14 | Company isolation and role checks held in every test; SEC-09 and SEC-14 fixed |
| A02 Security Misconfiguration | SEC-04, SEC-05, SEC-06, SEC-07, SEC-08, SEC-16, SEC-17 | All fixed except SEC-05 (owner action) |
| A03 Software Supply Chain Failures | SEC-01, SEC-02, SEC-18 | Dependencies patched; CI and Dependabot in place |
| A04 Cryptographic Failures | SEC-05, SEC-16 | bcrypt (cost 12) and HS256 with a 32+ character production secret are sound; SEC-16 fixed |
| A05 Injection | — | No issues: queries are parameterised, raw SQL uses bound values, operator objects are rejected, React escapes output |
| A06 Insecure Design | — | No issues: workflow rules enforced on the server, row locks against races, server-assigned identifiers |
| A07 Authentication Failures | SEC-03, SEC-04, SEC-06, SEC-11, SEC-15 | All fixed |
| A08 Software or Data Integrity Failures | SEC-13, SEC-18 | Download hardening and CI done; virus scanning open |
| A09 Security Logging and Alerting Failures | SEC-12 | Sign-in logging done; alerting open |
| A10 Mishandling of Exceptional Conditions | — | No issues: malformed input returns 400 without stack traces; database errors are mapped |

### OWASP API Security Top 10:2023

| Category | Findings | Status |
| --- | --- | --- |
| API1 Broken Object Level Authorization | — | No issues across 18 endpoints, uploads, and list views |
| API2 Broken Authentication | SEC-03, SEC-11 | Fixed |
| API3 Broken Object Property Level Authorization | SEC-14 | Mass assignment blocked; responses trimmed |
| API4 Unrestricted Resource Consumption | SEC-02, SEC-03 | Fixed; 100 KB body and 10 MB upload limits hold |
| API5 Broken Function Level Authorization | SEC-09 | Fixed |
| API6 Unrestricted Access to Sensitive Business Flows | — | No issues: approvals, publication, and CAPA verification check the assigned person |
| API7 Server Side Request Forgery | — | Not applicable: the backend makes no outbound requests |
| API8 Security Misconfiguration | SEC-07, SEC-08 | Fixed |
| API9 Improper Inventory Management | SEC-18 | CI in place; an API inventory and version policy can wait until launch |
| API10 Unsafe Consumption of APIs | — | Not applicable: no third-party APIs are consumed |

## Controls that held up

All 56 live attack tests passed; these controls should be kept as they are. They are rerun by `backend/test/security/`.

| Control | What was tried | Result |
| --- | --- | --- |
| Company isolation | One company's admin read, edited, submitted, approved, published, downloaded, or marked items on 18 of another company's endpoints; uploads and form records against its objects; 9 list views searched for its data | All refused (404 or 403); no foreign data in any list |
| Role checks | Plain employee on member admin, platform console, publishing, approving, change-request review; Tenant Admin on platform console | All refused (403 or 409) |
| Token integrity | At the audit: `alg: none`, edited payload, expired token, a tenant user's token rewritten to Platform Admin scope. Since SEC-06: made-up, altered, expired, idle, and signed-out session cookies | All refused (401); the database re-check on every request blocks scope forgery |
| Account changes take effect at once | Suspended users and companies, demoted admins | Access ends on the next request, not at token expiry |
| Mass assignment | `isPlatformAdmin`, `tenantId`, `status` sent to the member update | Ignored by the request whitelist |
| Password storage | Searched 9 responses for hashes | bcrypt with cost 12; hashes omitted from every query by default |
| Injection | SQL-like ids, Prisma operator objects in login fields, prototype pollution, invalid nested form fields | All rejected or harmless |
| Rendering | `<script>` stored in a document title | Kept as text; no `dangerouslySetInnerHTML` anywhere |
| Files | SVG disguised as PNG, header injection in file names, path traversal names | Rejected or neutralised; storage paths are server-generated; downloads are `attachment` |
| Errors and limits | Malformed JSON, 200 KB body, `/.env` | 400 without stack trace; 413; 404 |
| Production secret | Start with no or weak `JWT_SECRET` in production mode | Backend refuses to start |
| Workflow integrity | 371-check audit and CAPA suite | Server-side rules, row locks against double clicks |

## Remediation plan

Each fix adds its attack to `backend/test/security/`, so a rerun proves it and guards against regressions. Most of batch 2 overlaps Phase 0 of the [PRD](PRD.md).

### Batch 1: before any server is exposed

- [x] SEC-01 · Upgrade Next.js to 16.5.3 or later
- [x] SEC-02 · Upgrade backend dependencies
- [x] SEC-03 · Login throttling and 15-minute lockout
- [x] SEC-04 · Seed refuses production and requires `SEED_PASSWORD`; forced password change on first sign-in
- [ ] SEC-05 · Rotate the exposed credential (owner action)
- [x] SEC-07 · CORS allowlist from `CORS_ORIGINS`
- [x] SEC-08 · Security headers on the API and frontend; no `X-Powered-By`
- [x] SEC-16 and SEC-17 · No published development secret; working `start:prod`

### Batch 2: before a first client

- [x] SEC-06 · Cookie sessions with CSRF protection, nonce-based CSP, logout endpoint, session revocation
- [ ] SEC-10 · Customer-granted, time-limited support access; company-filtered audit log
- [ ] SEC-12 · Alerts on bursts of failed sign-ins (logging done)
- [ ] SEC-13 · Virus scanning and object storage (download hardening done)
- [x] SEC-14 · Trim response fields
- [x] SEC-15 · Lower-case emails with a migration
- [x] SEC-18 · CI with `npm audit` and the API test suites; Dependabot (secret scanning: repository setting)
- [x] SEC-09 · Audit log limited to admins and the Management Representative
- [x] SEC-11 · Constant-time login and neutral invite message

After both batches, rerun the full audit and book an external penetration test before the first client goes live.
