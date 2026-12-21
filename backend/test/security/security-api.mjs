// Live security tests against a local Quality ERP instance (fresh DB + fixtures). Prints PASS/FAIL and observations.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import crypto from 'node:crypto';
const require = createRequire(new URL('../../package.json', import.meta.url));
const pg = require('pg');
if (process.env.QUALITY_TEST_DB !== '1' || !process.env.SEED_PASSWORD) {
  console.error('Refusing to run: this adds test data and locks accounts. Use a throwaway database, start the backend with TRUST_PROXY=1, and set QUALITY_TEST_DB=1 and SEED_PASSWORD.');
  process.exit(1);
}
const API = process.env.API_URL ?? 'http://localhost:3000';
const WEB = process.env.WEB_URL ?? 'http://localhost:3001';
const PASSWORD = process.env.SEED_PASSWORD;
const out = { pass: 0, fail: [], notes: [] };
const check = (name, ok, detail = '') => { if (ok) out.pass++; else { out.fail.push(`${name} :: ${detail}`); console.log('FAIL', name, detail); } };
const note = (s) => { out.notes.push(s); console.log('NOTE', s); };
// A signed-in session as these tests carry it: "<session cookie>|<CSRF token>". The browser keeps the
// cookie (HttpOnly) and the app sends the CSRF token in the X-CSRF-Token header on changes.
const auth = (session) => {
  if (!session) return {};
  const [cookie, csrf] = session.split('|');
  return { cookie, 'x-csrf-token': csrf };
};
const sessionCookieOf = (res) => (res.headers.getSetCookie?.() ?? []).find((c) => c.startsWith('erp_session='));
async function call(token, method, path, body, extraHeaders = {}, raw = false) {
  const headers = { ...auth(token), ...extraHeaders };
  let payload;
  if (raw) payload = body; else if (body !== undefined && method !== 'GET') { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(API + path, { method, headers, body: payload });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  const cookie = sessionCookieOf(res);
  const session = cookie && data?.csrfToken ? `${cookie.split(';')[0]}|${data.csrfToken}` : undefined;
  return { status: res.status, data, text, headers: res.headers, session, setCookie: cookie };
}
const db = new pg.Client({ connectionString: fs.readFileSync(new URL('../../.env', import.meta.url), 'utf8').match(/^DATABASE_URL=(.*)$/m)[1].replace(/"/g, '') });
await db.connect();
const login = async (email, subdomain = 'acme') => (await call(null, 'POST', '/auth/tenant/login', { subdomain, email, password: PASSWORD })).session;
const T = {
  admin: await login('tenant.admin@acme.com'), mr: await login('management.rep@acme.com'), ceo: await login('ceo@acme.com'),
  viewer: await login('viewer@acme.com'), op: await login('operator@acme.com'),
  gx: await login('admin@globex.com', 'globex'), gw: await login('worker@globex.com', 'globex'),
  pa: (await call(null, 'POST', '/auth/platform/login', { email: 'hamzakhannaghar1998@gmail.com', password: PASSWORD })).session,
};
for (const [k, v] of Object.entries(T)) if (!v) throw new Error('login failed ' + k);
const id = async (email) => (await db.query('SELECT id FROM "User" WHERE email=$1', [email])).rows[0].id;
const U = { admin: await id('tenant.admin@acme.com'), mr: await id('management.rep@acme.com'), ceo: await id('ceo@acme.com'), viewer: await id('viewer@acme.com'), gx: await id('admin@globex.com') };
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

// ---------- Build Acme data ----------
const proc = await call(T.admin, 'POST', '/documents/procedures', { title: 'Receiving <script>alert(1)</script>', controlNumber: 'QSP-SEC-01', versionLabel: 'Rev 0', revisionNumber: 1, effectiveDate: day(0), preparedByEmail: 'tenant.admin@acme.com', reviewedByEmail: 'management.rep@acme.com', approvedByEmail: 'ceo@acme.com', purpose: 'p', scope: 's' });
if (proc.status !== 201) throw new Error('procedure ' + proc.text);
const docId = proc.data.id ?? proc.data.document?.id;
await call(T.admin, 'POST', `/documents/${docId}/submit`);
const docFull = (await call(T.admin, 'GET', `/documents/${docId}`)).data;
const versionId = docFull.versions[0].id;
await call(T.mr, 'POST', `/documents/versions/${versionId}/decision`, { decision: 'APPROVED' });
await call(T.ceo, 'POST', `/documents/versions/${versionId}/decision`, { decision: 'APPROVED' });
const pub = await call(T.admin, 'POST', `/documents/versions/${versionId}/publish`, {});
note(`setup publish -> ${pub.status}`);
const cr = await call(T.op, 'POST', '/documents/change-requests', { documentId: docId, existingRequirement: 'a', proposedChange: 'b', reason: 'c' });
const crId = cr.data.id;
const tpl = await call(T.admin, 'POST', '/forms/templates', { title: 'Calibration log', controlNumber: 'FR-01', fields: [{ fieldKey: 'reading', label: 'Reading', type: 'TEXT', required: true }], approverId: U.ceo });
const tplId = tpl.data.id;
const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const up = (token, path, buf, type, name) => { const f = new FormData(); f.append('file', new Blob([buf], { type }), name); return call(token, 'POST', path, f, {}, true); };
const fileUp = await up(T.admin, `/files/documents/${docId}`, pdf, 'application/pdf', 'evidence.pdf');
const fileId = fileUp.data.id;
const finding = await call(T.op, 'POST', '/findings', { source: 'NONCONFORMANCE', severity: 'MINOR', title: 't', description: 'd' });
const notif = (await call(T.ceo, 'GET', '/notifications')).data;
const notifId = Array.isArray(notif) && notif[0]?.id;
const tasks = (await call(T.ceo, 'GET', '/training/tasks')).data;
const taskId = Array.isArray(tasks) && tasks[0]?.id;
note(`setup ids: doc=${!!docId} version=${!!versionId} cr=${!!crId} tpl=${!!tplId} file=${!!fileId} finding=${!!finding.data.id} notif=${!!notifId} task=${!!taskId}`);

// ---------- A01 Broken access control: cross-company (IDOR) ----------
const idor = [
  ['GET', `/documents/${docId}`], ['PUT', `/documents/procedures/${docId}`, { title: 'x', controlNumber: 'x', versionLabel: 'x', revisionNumber: 1, preparedByEmail: 'admin@globex.com', reviewedByEmail: 'admin@globex.com', approvedByEmail: 'admin@globex.com' }],
  ['POST', `/documents/${docId}/submit`], ['GET', `/documents/change-requests/${crId}`], ['POST', `/documents/change-requests/${crId}/review`, { decision: 'ACCEPTED', comment: 'x' }],
  ['POST', `/documents/change-requests/${crId}/incorporate`, {}], ['POST', `/documents/versions/${versionId}/decision`, { decision: 'APPROVED' }],
  ['POST', `/documents/versions/${versionId}/publish`, {}], ['GET', `/forms/templates/${tplId}`], ['PUT', `/forms/templates/${tplId}`, { title: 'x', controlNumber: 'x', fields: [] }],
  ['POST', `/forms/templates/${tplId}/submit`, { approverId: U.gx }], ['GET', `/files/${fileId}/download`],
  ['PATCH', `/notifications/${notifId}/read`], ['PATCH', `/training/tasks/${taskId}/complete`], ['GET', `/findings/${finding.data.id}`],
  ['GET', `/tenant-admin/members/${U.admin}`], ['PUT', `/tenant-admin/members/${U.admin}`, { role: 'MEMBER' }], ['DELETE', `/tenant-admin/members/${U.viewer}`],
];
for (const [m, p, b] of idor) {
  const r = await call(T.gx, m, p, b);
  check(`globex admin ${m} ${p.replace(/[0-9a-f-]{36}/g, ':id')} denied`, [403, 404, 400].includes(r.status), `${r.status} ${r.text.slice(0, 120)}`);
}
const gxUp = await up(T.gx, `/files/documents/${docId}`, pdf, 'application/pdf', 'x.pdf');
check('globex upload to acme document denied', gxUp.status === 404, gxUp.status);
const gxRec = await call(T.gx, 'POST', '/forms/records', { templateId: tplId, values: {} });
check('globex record against acme template denied', [400, 403, 404, 409].includes(gxRec.status), gxRec.status + ' ' + gxRec.text.slice(0, 100));
const gxProc = await call(T.gx, 'POST', '/documents/procedures', { tenantSlug: 'acme', title: 'x', controlNumber: 'GX-1', versionLabel: 'r', revisionNumber: 1, preparedByEmail: 'admin@globex.com', reviewedByEmail: 'admin@globex.com', approvedByEmail: 'admin@globex.com' });
check('tenantSlug in body cannot create in another company', gxProc.status !== 201 || (await db.query('SELECT t.subdomain FROM "Document" d JOIN "Tenant" t ON t.id=d."tenantId" WHERE d."controlNumber"=$1', ['GX-1'])).rows[0]?.subdomain === 'globex', gxProc.status);
const gxProc2 = await call(T.gx, 'POST', '/documents/procedures', { title: 'x', controlNumber: 'GX-2', versionLabel: 'r', revisionNumber: 1, preparedByEmail: 'tenant.admin@acme.com', reviewedByEmail: 'admin@globex.com', approvedByEmail: 'admin@globex.com' });
check('cannot assign another company user as Prepared By', gxProc2.status === 400 || gxProc2.status === 404, gxProc2.status);
for (const [name, path] of [['documents', '/documents'], ['change requests', '/documents/change-requests'], ['form templates', '/forms/templates'], ['records', '/forms/records'], ['directory', '/directory/people'], ['audit log', '/audit-logs'], ['notifications', '/notifications'], ['approvals', '/documents/approvals'], ['findings', '/findings']]) {
  const r = await call(T.gx, 'GET', path);
  const leaked = JSON.stringify(r.data).includes('acme') || JSON.stringify(r.data).includes(docId);
  check(`globex list ${name} has no Acme data`, r.status === 200 && !leaked, `${r.status} leaked=${leaked}`);
}

// ---------- A01: vertical (role) checks inside Acme ----------
for (const [m, p, b] of [['GET', '/tenant-admin/members'], ['POST', '/tenant-admin/members', { email: 'x@acme.com', role: 'Tenant Admin', designation: 'x' }], ['PUT', `/tenant-admin/members/${U.viewer}`, { role: 'Tenant Admin' }], ['GET', '/platform-admin/tenants'], ['POST', '/platform-admin/tenants', { name: 'e', slug: 'e', subdomain: 'e' }]]) {
  const r = await call(T.viewer, m, p, b);
  check(`viewer ${m} ${p.replace(/[0-9a-f-]{36}/g, ':id')} denied`, r.status === 403, r.status);
}
const tAdminPA = await call(T.admin, 'GET', '/platform-admin/tenants');
check('tenant admin cannot use platform console', tAdminPA.status === 403, tAdminPA.status);
const viewerPublish = await call(T.viewer, 'POST', `/documents/versions/${versionId}/publish`, {});
check('viewer cannot publish documents', [403, 409].includes(viewerPublish.status), viewerPublish.status);
const viewerDecide = await call(T.viewer, 'POST', `/documents/versions/${versionId}/decision`, { decision: 'APPROVED' });
check('non-assigned user cannot approve', [403, 409, 404].includes(viewerDecide.status), viewerDecide.status);
check('SEC-09 plain employee cannot read the audit log', (await call(T.viewer, 'GET', '/audit-logs')).status === 403);
check('SEC-09 Management Representative can read the audit log', (await call(T.mr, 'GET', '/audit-logs')).status === 200);
check('SEC-09 Tenant Admin can read the audit log', (await call(T.admin, 'GET', '/audit-logs')).status === 200);
const viewerCRreview = await call(T.viewer, 'POST', `/documents/change-requests/${crId}/review`, { decision: 'ACCEPTED', comment: 'x' });
check('viewer cannot review change requests', [403, 400].includes(viewerCRreview.status), viewerCRreview.status);
// Self-escalation via member update
const selfUp = await call(T.admin, 'PUT', `/tenant-admin/members/${U.admin}`, { role: 'MEMBER' });
check('tenant admin cannot demote self (lockout guard)', selfUp.status === 403, selfUp.status);
const massAssign = await call(T.admin, 'PUT', `/tenant-admin/members/${U.viewer}`, { isPlatformAdmin: true, tenantId: (await db.query(`SELECT id FROM "Tenant" WHERE subdomain='globex'`)).rows[0].id, status: 'ACTIVE' });
const v = (await db.query('SELECT "isPlatformAdmin", "tenantId" FROM "User" WHERE id=$1', [U.viewer])).rows[0];
check('mass assignment: isPlatformAdmin / tenantId ignored', !v.isPlatformAdmin && massAssign.status < 500, JSON.stringify(v));
const newMember = await call(T.admin, 'POST', '/tenant-admin/members', { email: 'admin@globex.com', role: 'MEMBER', designation: 'x' });
check('SEC-11 invite of another company\'s email gives a neutral message', newMember.status === 409 && !/already exists|another (company|tenant)/i.test(newMember.data.message), newMember.data.message);
const sameMember = await call(T.admin, 'POST', '/tenant-admin/members', { email: 'ceo@acme.com', role: 'MEMBER', designation: 'x' });
check('invite of an existing own member says so', sameMember.status === 409 && /already a member/.test(sameMember.data.message), sameMember.data.message);
// Platform admin powers over customer data
const paDl = await fetch(`${API}/files/${fileId}/download`, { headers: auth(T.pa) });
if (paDl.status === 200) note('Platform Admin can download any company\'s evidence files');
const paDoc = await call(T.pa, 'GET', `/documents/${docId}`);
if (paDoc.status === 200) note('Platform Admin can read any company\'s documents');
const paLog = await call(T.pa, 'GET', '/audit-logs');
if (paLog.status === 200) note(`Platform Admin audit log view spans all companies (${paLog.data.length} entries)`);

// ---------- SEC-06 Sessions: HttpOnly cookie, CSRF token, server-side sign-out ----------
const fresh = await call(null, 'POST', '/auth/tenant/login', { subdomain: 'acme', email: 'qa.engineer@acme.com', password: PASSWORD }, { 'x-forwarded-for': '203.0.113.200' });
const cookieAttrs = (fresh.setCookie ?? '').toLowerCase();
check('SEC-06 sign-in sets an HttpOnly, SameSite=Strict session cookie', fresh.status === 201 && /httponly/.test(cookieAttrs) && /samesite=strict/.test(cookieAttrs) && /path=\//.test(cookieAttrs), fresh.setCookie);
check('SEC-06 the response body holds no session token, only the CSRF token and user', !('accessToken' in fresh.data) && typeof fresh.data.csrfToken === 'string' && fresh.data.csrfToken.length >= 40 && !fresh.text.includes(fresh.setCookie.split(';')[0].split('=')[1]), Object.keys(fresh.data).join(','));
check('SEC-06 sign-in responses are not cached', fresh.headers.get('cache-control') === 'no-store', fresh.headers.get('cache-control'));
const rawToken = fresh.session.split('|')[0].split('=')[1];
const storedSession = (await db.query(`SELECT "tokenHash", "expiresAt" - "createdAt" AS lifetime FROM "Session" WHERE "tokenHash" = $1`, [crypto.createHash('sha256').update(rawToken).digest('hex')])).rows[0];
const plainStored = Number((await db.query(`SELECT count(*) FROM "Session" WHERE "tokenHash" = $1`, [rawToken])).rows[0].count);
check('SEC-06 only a hash of the session token is stored', Boolean(storedSession) && plainStored === 0);
check('SEC-06 sessions last 8 hours at most', storedSession?.lifetime?.hours === 8, JSON.stringify(storedSession?.lifetime));
check('SEC-06 no cookie -> 401', (await call(null, 'GET', '/auth/me')).status === 401);
check('SEC-06 made-up session cookie -> 401', (await call(`erp_session=${'A'.repeat(43)}|x`, 'GET', '/auth/me')).status === 401);
check('SEC-06 altered session cookie -> 401', (await call(`erp_session=${rawToken.slice(0, -2)}xx|x`, 'GET', '/auth/me')).status === 401);
check('SEC-06 the old Bearer header is not accepted', (await call(null, 'GET', '/auth/me', undefined, { authorization: `Bearer ${rawToken}` })).status === 401);
const freshCookie = fresh.session.split('|')[0];
check('SEC-06 reading works without the CSRF header', (await call(null, 'GET', '/documents', undefined, { cookie: freshCookie })).status === 200);
const noCsrf = await call(null, 'POST', '/findings', { source: 'NONCONFORMANCE', severity: 'MINOR', title: 'csrf', description: 'd' }, { cookie: freshCookie });
check('SEC-06 a change without the CSRF header is refused', noCsrf.status === 403 && noCsrf.data.code === 'CSRF_TOKEN_INVALID', `${noCsrf.status} ${noCsrf.text.slice(0, 100)}`);
const wrongCsrf = await call(null, 'POST', '/findings', { source: 'NONCONFORMANCE', severity: 'MINOR', title: 'csrf', description: 'd' }, { cookie: freshCookie, 'x-csrf-token': T.admin.split('|')[1] });
check('SEC-06 another session\'s CSRF token is refused', wrongCsrf.status === 403 && wrongCsrf.data.code === 'CSRF_TOKEN_INVALID', wrongCsrf.status);
const freshMe = await call(fresh.session, 'GET', '/auth/me');
check('SEC-06 /auth/me returns the CSRF token for a newly opened tab', freshMe.status === 200 && freshMe.data.csrfToken === fresh.data.csrfToken);
const preflightEvil = await fetch(`${API}/findings`, { method: 'OPTIONS', headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type,x-csrf-token' } });
const preflightApp = await fetch(`${API}/findings`, { method: 'OPTIONS', headers: { origin: 'http://localhost:3001', 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type,x-csrf-token' } });
check('SEC-06 other websites cannot send the CSRF header; the app can', !preflightEvil.headers.get('access-control-allow-origin') && preflightApp.headers.get('access-control-allow-origin') === 'http://localhost:3001' && preflightApp.headers.get('access-control-allow-credentials') === 'true' && /x-csrf-token/i.test(preflightApp.headers.get('access-control-allow-headers') ?? ''));
// Expiry and idle timeout
const expiring = await call(null, 'POST', '/auth/tenant/login', { subdomain: 'acme', email: 'qa.engineer@acme.com', password: PASSWORD }, { 'x-forwarded-for': '203.0.113.201' });
const expiringHash = crypto.createHash('sha256').update(expiring.session.split('|')[0].split('=')[1]).digest('hex');
await db.query(`UPDATE "Session" SET "expiresAt" = now() - interval '1 minute' WHERE "tokenHash" = $1`, [expiringHash]);
check('SEC-06 an expired session -> 401', (await call(expiring.session, 'GET', '/auth/me')).status === 401);
const idle = await call(null, 'POST', '/auth/tenant/login', { subdomain: 'acme', email: 'qa.engineer@acme.com', password: PASSWORD }, { 'x-forwarded-for': '203.0.113.202' });
const idleHash = crypto.createHash('sha256').update(idle.session.split('|')[0].split('=')[1]).digest('hex');
await db.query(`UPDATE "Session" SET "lastSeenAt" = now() - interval '3 hours' WHERE "tokenHash" = $1`, [idleHash]);
check('SEC-06 a session idle for over 2 hours -> 401', (await call(idle.session, 'GET', '/auth/me')).status === 401);
// Sign-out
const logoutNoCsrf = await call(null, 'POST', '/auth/logout', undefined, { cookie: freshCookie });
check('SEC-06 sign-out needs the CSRF token too', logoutNoCsrf.status === 403);
const logout = await call(fresh.session, 'POST', '/auth/logout');
check('SEC-06 sign-out ends the session and clears the cookie', logout.status === 204 && /erp_session=;/.test(logout.headers.get('set-cookie') ?? '') && (await call(fresh.session, 'GET', '/auth/me')).status === 401, `${logout.status} ${logout.headers.get('set-cookie')}`);
check('SEC-06 a copied cookie stops working after sign-out', (await call(null, 'GET', '/documents', undefined, { cookie: freshCookie })).status === 401);
const deviceA = (await call(null, 'POST', '/auth/tenant/login', { subdomain: 'acme', email: 'qa.engineer@acme.com', password: PASSWORD }, { 'x-forwarded-for': '203.0.113.203' })).session;
const deviceB = (await call(null, 'POST', '/auth/tenant/login', { subdomain: 'acme', email: 'qa.engineer@acme.com', password: PASSWORD }, { 'x-forwarded-for': '203.0.113.204' })).session;
const everywhere = await call(deviceA, 'POST', '/auth/logout-all');
check('SEC-06 "sign out everywhere" ends every session of the account', everywhere.status === 204 && (await call(deviceA, 'GET', '/auth/me')).status === 401 && (await call(deviceB, 'GET', '/auth/me')).status === 401);
const sessionEvents = (await db.query(`SELECT action FROM "AuditLog" WHERE action IN ('LOGGED_OUT', 'LOGGED_OUT_EVERYWHERE')`)).rows.map((row) => row.action);
check('SEC-06 sign-outs are in the audit log', sessionEvents.includes('LOGGED_OUT') && sessionEvents.includes('LOGGED_OUT_EVERYWHERE'), JSON.stringify(sessionEvents));
check('SEC-06 a tenant session cannot use the platform console', [401, 403].includes((await call(T.ceo, 'GET', '/platform-admin/tenants')).status));
// Brute force / lockout (SEC-03), enumeration (SEC-11), sign-in logging (SEC-12). TRUST_PROXY=1 lets tests vary the address.
const attempt = (email, password, ip, subdomain = 'acme') => call(null, 'POST', '/auth/tenant/login', { subdomain, email, password }, { 'x-forwarded-for': ip });
const statuses = [];
for (let i = 0; i < 6; i++) statuses.push((await attempt('ceo@acme.com', `wrong-${i}`, '203.0.113.10')).status);
check('SEC-03 five wrong passwords are 401, the sixth is 429', statuses.slice(0, 5).every((x) => x === 401) && statuses[5] === 429, statuses.join(','));
// Timestamps are stored in UTC without a zone, so compare inside the database.
const lockedRow = (await db.query(`SELECT extract(epoch from ("lockedUntil" - (now() at time zone 'utc')))::int AS secs FROM "User" WHERE email=$1`, ['ceo@acme.com'])).rows[0];
check('SEC-03 account locked in the database for about 15 minutes', lockedRow.secs > 14 * 60 && lockedRow.secs <= 15 * 60, `${lockedRow.secs} s`);
const correctElsewhere = await attempt('ceo@acme.com', PASSWORD, '198.51.100.7');
check('SEC-03 correct password from a new address is refused while locked', correctElsewhere.status === 429, correctElsewhere.status);
const lockMsg = (await attempt('ceo@acme.com', 'x', '198.51.100.8')).data.message;
const unknownStatuses = [];
for (let i = 0; i < 6; i++) unknownStatuses.push((await attempt('nobody@acme.com', `wrong-${i}`, '203.0.113.20')).status);
check('SEC-11 unknown email behaves the same: five 401s then 429', unknownStatuses.slice(0, 5).every((x) => x === 401) && unknownStatuses[5] === 429, unknownStatuses.join(','));
const unknownMsg = (await attempt('nobody@acme.com', 'x', '203.0.113.20')).data.message;
check('SEC-11 same 429 message for locked and unknown accounts', lockMsg === unknownMsg, `${lockMsg} | ${unknownMsg}`);
// Spread across addresses: the database lockout still applies.
for (let i = 0; i < 5; i++) await attempt('operator@acme.com', `wrong-${i}`, `192.0.2.${i + 1}`);
check('SEC-03 lockout holds when guesses come from 5 different addresses', (await attempt('operator@acme.com', PASSWORD, '192.0.2.99')).status === 429);
await db.query(`UPDATE "User" SET "lockedUntil" = now() - interval '1 minute' WHERE email = 'operator@acme.com'`);
check('SEC-03 sign-in works again once the lock has expired', (await attempt('operator@acme.com', PASSWORD, '192.0.2.100')).status === 201);
const opRow = (await db.query('SELECT "failedLoginCount", "lockedUntil" FROM "User" WHERE email=$1', ['operator@acme.com'])).rows[0];
check('SEC-03 successful sign-in resets the counter', opRow.failedLoginCount === 0 && opRow.lockedUntil === null, JSON.stringify(opRow));
// Timing: unknown accounts now cost the same bcrypt comparison.
const time = async (email, ip) => { const s = process.hrtime.bigint(); await attempt(email, 'nope', ip); return Number(process.hrtime.bigint() - s) / 1e6; };
let knownT = 0, unknownT = 0;
for (let i = 0; i < 4; i++) { knownT += await time('management.rep@acme.com', `198.51.100.${30 + i}`); unknownT += await time(`ghost${i}@acme.com`, `198.51.100.${40 + i}`); }
check('SEC-11 login timing no longer reveals accounts (within 35%)', Math.abs(knownT - unknownT) / Math.max(knownT, unknownT) < 0.35, `known ${(knownT / 4).toFixed(0)} ms, unknown ${(unknownT / 4).toFixed(0)} ms`);
await db.query(`UPDATE "User" SET "failedLoginCount" = 0 WHERE email = 'management.rep@acme.com'`);
// Sign-in events in the audit log.
const signIns = (await db.query(`SELECT action, count(*)::int AS n FROM "AuditLog" WHERE action LIKE 'LOGIN_%' OR action = 'ACCOUNT_LOCKED' GROUP BY action`)).rows;
const by = Object.fromEntries(signIns.map((r) => [r.action, r.n]));
check('SEC-12 sign-in success, failure, block, and lockout are logged', by.LOGIN_SUCCEEDED > 0 && by.LOGIN_FAILED > 0 && by.LOGIN_BLOCKED > 0 && by.ACCOUNT_LOCKED >= 2, JSON.stringify(by));
const failEntry = (await db.query(`SELECT details FROM "AuditLog" WHERE action='LOGIN_FAILED' ORDER BY "createdAt" DESC LIMIT 1`)).rows[0].details;
check('SEC-12 failed sign-in records the address', typeof failEntry.address === 'string' && failEntry.address.length > 0, JSON.stringify(failEntry));
// Password hash leakage anywhere
const bodies = [];
for (const [t, p] of [[T.admin, '/tenant-admin/members'], [T.admin, `/documents/${docId}`], [T.admin, '/directory/people'], [T.admin, '/documents/approvals'], [T.pa, '/platform-admin/tenants'], [T.admin, '/auth/me'], [T.admin, '/findings'], [T.admin, '/audit-logs']]) bodies.push((await call(t, 'GET', p)).text);
const pt = (await call(T.pa, 'GET', '/platform-admin/tenants')).data;
if (Array.isArray(pt) && pt[0]) bodies.push((await call(T.pa, 'GET', `/platform-admin/tenants/${pt[0].id}`)).text);
check('no password hashes in any response', !bodies.some((b) => /\$2[aby]\$/.test(b) || b.includes('passwordHash')));

// ---------- A05 Security misconfiguration ----------
const root = await fetch(API + '/', { headers: { Origin: 'https://evil.example' } });
check('SEC-07 CORS gives no access to evil.example', !root.headers.get('access-control-allow-origin'), root.headers.get('access-control-allow-origin'));
const okOrigin = await fetch(API + '/', { headers: { Origin: 'http://localhost:3001' } });
check('SEC-07 CORS allows the configured frontend', okOrigin.headers.get('access-control-allow-origin') === 'http://localhost:3001', okOrigin.headers.get('access-control-allow-origin'));
const pre = await fetch(API + '/documents', { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' } });
check('SEC-07 preflight from evil.example gets no CORS approval', !pre.headers.get('access-control-allow-origin'), `${pre.status} ${pre.headers.get('access-control-allow-origin')}`);
const hdrs = Object.fromEntries((await fetch(API + '/')).headers);
check('SEC-08 API sends security headers and no X-Powered-By', !hdrs['x-powered-by'] && hdrs['strict-transport-security'] && hdrs['x-content-type-options'] === 'nosniff' && hdrs['x-frame-options'] && hdrs['content-security-policy'], JSON.stringify(hdrs));
{ const fh = Object.fromEntries((await fetch(`${WEB}/login`)).headers);
  check('SEC-08 frontend sends CSP, frame, nosniff, HSTS headers and no X-Powered-By', !fh['x-powered-by'] && /frame-ancestors 'none'/.test(fh['content-security-policy'] ?? '') && /connect-src 'self' http:\/\/localhost:3000/.test(fh['content-security-policy'] ?? '') && fh['x-frame-options'] === 'DENY' && fh['x-content-type-options'] === 'nosniff' && fh['strict-transport-security'], JSON.stringify(fh)); }
// SEC-06: scripts run only with a fresh per-request nonce; injected inline scripts do not.
const pageA = await fetch(`${WEB}/login`);
const pageB = await fetch(`${WEB}/login`);
const cspA = pageA.headers.get('content-security-policy') ?? '';
const nonceA = cspA.match(/'nonce-([^']+)'/)?.[1];
const htmlA = await pageA.text();
check('SEC-06 frontend CSP allows scripts only with a nonce (no unsafe-inline scripts)', Boolean(nonceA) && /script-src[^;]*'strict-dynamic'/.test(cspA) && !/script-src[^;]*'unsafe-inline'/.test(cspA), cspA);
check('SEC-06 each page view gets a different nonce', nonceA !== (pageB.headers.get('content-security-policy') ?? '').match(/'nonce-([^']+)'/)?.[1]);
const scriptTags = htmlA.match(/<script\b[^>]*>/g) ?? [];
check('SEC-06 every script tag on the page carries the nonce', scriptTags.length > 0 && scriptTags.every((tag) => tag.includes(`nonce="${nonceA}"`)), `${scriptTags.length} tags; ${scriptTags.find((tag) => !tag.includes(`nonce="${nonceA}"`)) ?? ''}`);
const bad = await call(T.admin, 'POST', '/findings', '{"source":', { 'content-type': 'application/json' }, true);
check('malformed JSON gives 400 without stack trace', bad.status === 400 && !/at \w+ \(|node_modules/.test(bad.text), bad.status + ' ' + bad.text.slice(0, 120));
const big = await call(T.admin, 'POST', '/findings', JSON.stringify({ source: 'NONCONFORMANCE', severity: 'MINOR', title: 't', description: 'x'.repeat(200_000) }), { 'content-type': 'application/json' }, true);
note(`200 KB JSON body -> ${big.status} (default body limit)`);
const huge = await call(T.admin, 'POST', '/forms/records', JSON.stringify({ templateId: tplId, values: { reading: 'x'.repeat(90_000) } }), { 'content-type': 'application/json' }, true);
note(`90 KB record value -> ${huge.status}`);
const unknownRoute = await call(null, 'GET', '/.env');
check('/.env not served', unknownRoute.status === 404 && !unknownRoute.text.includes('DATABASE_URL'));

// ---------- A03 Injection ----------
const sqli = await call(T.admin, 'GET', `/documents/${encodeURIComponent("' OR 1=1 --")}`);
check('SQL-like id handled safely', [400, 404].includes(sqli.status), sqli.status);
const nosql = await call(null, 'POST', '/auth/tenant/login', { subdomain: 'acme', email: { contains: '@' }, password: 'x' });
check('operator object in login email rejected', nosql.status === 400, nosql.status);
const nosql2 = await call(null, 'POST', '/auth/tenant/login', { subdomain: { not: 'x' }, email: 'ceo@acme.com', password: PASSWORD });
check('operator object in subdomain rejected', nosql2.status === 400, nosql2.status);
const stored = (await call(T.admin, 'GET', `/documents/${docId}`)).data.title;
note(`stored title kept as text: ${stored} (React escapes on render; no dangerouslySetInnerHTML in the frontend)`);
const proto = await call(T.admin, 'POST', '/forms/records', JSON.parse(`{"templateId":"${tplId}","values":{"__proto__":{"polluted":true},"reading":"1"}}`));
check('prototype pollution attempt has no effect', ({}).polluted === undefined && proto.status < 500, proto.status);
const badFields = await call(T.admin, 'POST', '/forms/templates', { title: 'x', controlNumber: 'FR-X', fields: [{ fieldKey: { $ne: 1 }, label: 7, type: 'NOPE' }] });
note(`form template with invalid nested field types -> ${badFields.status} ${badFields.text.slice(0, 100)}`);

// ---------- Files ----------
const html = Buffer.from('%PDF-1.4\n<html><script>alert(document.domain)</script></html>');
const poly = await up(T.admin, `/files/documents/${docId}`, html, 'application/pdf', 'poly.pdf');
if (poly.status === 201) { const r = await fetch(`${API}/files/${poly.data.id}/download`, { headers: auth(T.admin) }); check('SEC-13 downloads are nosniff, sandboxed attachments', r.headers.get('x-content-type-options') === 'nosniff' && /sandbox/.test(r.headers.get('content-security-policy') ?? '') && /^attachment/.test(r.headers.get('content-disposition') ?? ''), JSON.stringify(Object.fromEntries(r.headers))); }
const svg = await up(T.admin, `/files/documents/${docId}`, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'image/png', 'x.png');
check('SVG disguised as PNG rejected', svg.status === 400, svg.status);
const crlf = await up(T.admin, `/files/documents/${docId}`, pdf, 'application/pdf', 'a"\r\nSet-Cookie: x=1.pdf');
if (crlf.status === 201) { const r = await fetch(`${API}/files/${crlf.data.id}/download`, { headers: auth(T.admin) }); check('filename header injection neutralised', !r.headers.get('set-cookie'), r.headers.get('content-disposition')); }
const trav = await up(T.admin, `/files/documents/${docId}`, pdf, 'application/pdf', '../../../../etc/passwd.pdf');
check('path traversal filename stored safely', trav.status === 201 && !(await db.query('SELECT "storageKey" FROM "FileAsset" WHERE id=$1', [trav.data.id])).rows[0].storageKey.includes('..'), JSON.stringify(trav.data).slice(0, 160));
check('SEC-14 upload response holds only what the page needs', trav.status === 201 && JSON.stringify(Object.keys(trav.data).sort()) === JSON.stringify(['createdAt', 'id', 'mimeType', 'originalName', 'sizeBytes', 'uploadStatus']), JSON.stringify(Object.keys(trav.data)));

// ---------- A09 Logging ----------
const logActions = new Set((await db.query('SELECT DISTINCT action FROM "AuditLog"')).rows.map((r) => r.action));
note(`sign-in actions in the audit log: ${[...logActions].filter((a) => /LOGIN|LOCKED/.test(a)).join(', ')}`);
// Credential stuffing from one address across many emails: the address is blocked after 30 failures.
const stuff = [];
for (let i = 0; i < 31; i++) stuff.push((await attempt(`user${i}@acme.com`, 'x', '203.0.113.99')).status);
check('SEC-03 one address is blocked after 30 failures across emails', stuff.slice(0, 30).every((x) => x === 401) && stuff[30] === 429, stuff.slice(-3).join(','));
check('SEC-03 that block also stops a valid sign-in from the same address', (await attempt('tenant.admin@acme.com', PASSWORD, '203.0.113.99')).status === 429);
check('SEC-03 other addresses are unaffected', (await attempt('tenant.admin@acme.com', PASSWORD, '203.0.113.100')).status === 201);

// ---------- SEC-15 Email addresses are case-insensitive ----------
const mixedLogin = await call(null, 'POST', '/auth/tenant/login', { subdomain: ' ACME ', email: '  Management.Rep@ACME.com ', password: PASSWORD }, { 'x-forwarded-for': '198.51.100.150' });
check('SEC-15 sign-in works whatever the email\'s letter case', mixedLogin.status === 201 && mixedLogin.data.user?.email === 'management.rep@acme.com', `${mixedLogin.status} ${mixedLogin.data.user?.email}`);
const mixedPa = await call(null, 'POST', '/auth/platform/login', { email: 'HamzaKhanNaghar1998@Gmail.com', password: PASSWORD }, { 'x-forwarded-for': '198.51.100.151' });
check('SEC-15 Platform Admin sign-in works whatever the letter case', mixedPa.status === 201, mixedPa.status);
const dupCase = await call(T.admin, 'POST', '/tenant-admin/members', { email: 'CEO@Acme.COM', role: 'MEMBER', designation: 'x' });
check('SEC-15 inviting an existing member with different letter case is refused', dupCase.status === 409 && /already a member/.test(dupCase.data.message), `${dupCase.status} ${dupCase.data.message}`);
const dupOther = await call(T.admin, 'POST', '/tenant-admin/members', { email: 'Admin@GLOBEX.com', role: 'MEMBER', designation: 'x' });
check('SEC-15 another company\'s email in different case is refused neutrally', dupOther.status === 409 && !/already a member/.test(dupOther.data.message), `${dupOther.status} ${dupOther.data.message}`);
const newMixed = await call(T.admin, 'POST', '/tenant-admin/members', { email: ' New.Person@Acme.COM ', role: 'MEMBER', designation: 'Inspector' });
const storedMixed = (await db.query(`SELECT email FROM "User" WHERE lower(email) = 'new.person@acme.com'`)).rows.map((row) => row.email);
check('SEC-15 new members are stored in lower case', newMixed.status === 201 && newMixed.data.email === 'new.person@acme.com' && storedMixed.join() === 'new.person@acme.com', `${newMixed.status} ${JSON.stringify(storedMixed)}`);
const paAssign = await call(T.pa, 'POST', `/platform-admin/tenants/${(await db.query(`SELECT id FROM "Tenant" WHERE subdomain='globex'`)).rows[0].id}/admin`, { email: 'Tenant.Admin@ACME.com' });
check('SEC-15 Platform Admin cannot assign another company\'s user by changing letter case', paAssign.status === 409 || paAssign.status === 404, `${paAssign.status} ${paAssign.text.slice(0, 120)}`);
let checkRefused = false;
try { await db.query(`INSERT INTO "User" (id, email, name, "updatedAt") VALUES (gen_random_uuid(), 'Mixed@Case.com', 'x', now())`); } catch (error) { checkRefused = /User_email_lowercase/.test(error.message); }
check('SEC-15 the database refuses mixed-case email addresses', checkRefused);
const upperProc = await call(T.admin, 'POST', '/documents/procedures', { title: 'Case test', controlNumber: 'QSP-SEC-15', versionLabel: 'Rev 0', revisionNumber: 1, effectiveDate: day(0), preparedByEmail: 'TENANT.ADMIN@acme.com', reviewedByEmail: 'Management.Rep@Acme.com', approvedByEmail: 'ceo@ACME.COM', purpose: 'p', scope: 's' });
check('SEC-15 document assignees can be entered in any letter case', upperProc.status === 201, `${upperProc.status} ${upperProc.text.slice(0, 120)}`);
// Put it in the Management Representative's approval queue so that response is scanned below.
await call(T.admin, 'POST', `/documents/${upperProc.data.id ?? upperProc.data.document?.id}/submit`);

// ---------- SEC-14 Responses carry only what screens need ----------
const auditList = (await call(T.admin, 'GET', '/audits')).data;
const templateList = (await call(T.admin, 'GET', '/forms/templates')).data;
const scanned = [
  [T.admin, '/documents'], [T.admin, `/documents/${docId}`], [T.mr, '/documents/approvals'], [T.admin, '/documents/change-requests'],
  [T.admin, `/documents/change-requests/${crId}`], [T.admin, '/documents/periodic-reviews/due'], [T.admin, '/forms/templates'],
  [T.admin, `/forms/templates/${tplId}`], [T.admin, '/forms/records'], [T.ceo, '/forms/approvals'], [T.admin, '/directory/people'],
  [T.admin, '/notifications'], [T.admin, '/training/tasks'], [T.admin, '/findings'], [T.admin, `/findings/${finding.data.id}`],
  [T.admin, '/audits'], [T.admin, '/quality/my-work'], [T.admin, '/tenant-admin/members'], [T.admin, `/tenant-admin/members/${U.viewer}`],
  [T.admin, '/audit-logs'], [T.pa, '/platform-admin/tenants'], [T.pa, '/documents'],
];
if (Array.isArray(auditList) && auditList[0]) scanned.push([T.admin, `/audits/${auditList[0].id}`]);
if (Array.isArray(templateList) && templateList[0]) scanned.push([T.admin, `/forms/templates/${templateList[0].id}`]);
const ptList = (await call(T.pa, 'GET', '/platform-admin/tenants')).data;
for (const tenant of Array.isArray(ptList) ? ptList : []) scanned.push([T.pa, `/platform-admin/tenants/${tenant.id}`]);
const secretKeys = ['passwordHash', 'storageKey', 'failedLoginCount', 'lockedUntil', 'passwordChangedAt', 'mustChangePassword'];
const userRowKeys = ['systemRole', 'isPlatformAdmin', 'tenantId'];
const leaks = [];
const walk = (value, path, where) => {
  if (Array.isArray(value)) return value.forEach((item, index) => walk(item, `${path}[${index}]`, where));
  if (!value || typeof value !== 'object') return;
  for (const key of Object.keys(value)) if (secretKeys.includes(key)) leaks.push(`${where} ${path}.${key}`);
  // A nested person (assignee, approver, uploader) should be a short summary, never a whole user row.
  if (path !== '' && 'email' in value && userRowKeys.some((key) => key in value)) leaks.push(`${where} ${path} is a full user row`);
  for (const [key, child] of Object.entries(value)) {
    // Audit-log details are the record of what happened (e.g. when a lockout ends); they are for admins only.
    if (where === '/audit-logs' && key === 'details') continue;
    walk(child, `${path}.${key}`, where);
  }
};
for (const [token, path] of scanned) {
  const response = await call(token, 'GET', path);
  if (response.status !== 200) { leaks.push(`${path} -> ${response.status}`); continue; }
  walk(response.data, '', path.replace(/[0-9a-f-]{36}/g, ':id'));
}
check(`SEC-14 ${scanned.length} read endpoints return no secrets, storage paths, or whole user rows`, leaks.length === 0, leaks.slice(0, 8).join(' | '));
const meBody = (await call(T.admin, 'GET', '/auth/me')).data;
check('SEC-14 /auth/me gives the profile without sign-in counters', !('failedLoginCount' in meBody) && !('lockedUntil' in meBody) && !('passwordHash' in meBody) && meBody.mustChangePassword === false, JSON.stringify(Object.keys(meBody)));

// ---------- SEC-04 Forced password change; changing a password ends other sessions ----------
const viewerFirst = T.viewer;
await db.query(`UPDATE "User" SET "mustChangePassword" = true WHERE email = 'viewer@acme.com'`);
const forcedLogin = await call(null, 'POST', '/auth/tenant/login', { subdomain: 'acme', email: 'viewer@acme.com', password: PASSWORD }, { 'x-forwarded-for': '198.51.100.160' });
check('SEC-04 sign-in tells the app a password change is required', forcedLogin.status === 201 && forcedLogin.data.user?.mustChangePassword === true, `${forcedLogin.status} ${JSON.stringify(forcedLogin.data.user)}`);
const forcedToken = forcedLogin.session;
const blockedCalls = [];
for (const [m, path] of [['GET', '/documents'], ['GET', '/notifications'], ['POST', '/findings'], ['GET', '/directory/people']]) {
  const response = await call(forcedToken, m, path, m === 'POST' ? { source: 'NONCONFORMANCE', severity: 'MINOR', title: 't', description: 'd' } : undefined);
  if (!(response.status === 403 && response.data.code === 'PASSWORD_CHANGE_REQUIRED')) blockedCalls.push(`${m} ${path} -> ${response.status}`);
}
check('SEC-04 every other API call is refused until the password is changed', blockedCalls.length === 0, blockedCalls.join(', '));
check('SEC-04 an older token is refused too', (await call(viewerFirst, 'GET', '/documents')).status === 403);
const meForced = await call(forcedToken, 'GET', '/auth/me');
check('SEC-04 /auth/me still works and reports the requirement', meForced.status === 200 && meForced.data.mustChangePassword === true, `${meForced.status} ${meForced.data.mustChangePassword}`);
const change = (token, currentPassword, newPassword, ip = '198.51.100.161') => call(token, 'POST', '/auth/change-password', { currentPassword, newPassword }, { 'x-forwarded-for': ip });
const NEW_PASSWORD = `${PASSWORD}-viewer-new`;
const rules = [
  ['wrong current password', await change(forcedToken, 'not-my-password', NEW_PASSWORD), /current password is not correct/],
  ['new password under 12 characters', await change(forcedToken, PASSWORD, 'short-pw'), /at least 12/],
  ['new password of spaces', await change(forcedToken, PASSWORD, ' '.repeat(14)), /at least 12/],
  ['new password the same as the current one', await change(forcedToken, PASSWORD, PASSWORD), /different/],
  ['published password', await change(forcedToken, PASSWORD, 'ChangeMe123!'), /published/],
  ['password over 72 bytes', await change(forcedToken, PASSWORD, 'é'.repeat(40)), /too long/],
];
for (const [name, response, message] of rules) check(`SEC-04 change refused: ${name}`, response.status === 400 && message.test(response.data.message), `${response.status} ${response.data.message}`);
check('SEC-04 change-password needs a signed-in user', (await change(null, PASSWORD, NEW_PASSWORD)).status === 401);
const changed = await change(forcedToken, PASSWORD, NEW_PASSWORD);
check('SEC-04 password change succeeds and starts a new session', changed.status === 200 && typeof changed.session === 'string' && changed.session !== forcedToken && changed.data.user?.mustChangePassword === false, `${changed.status} ${changed.text.slice(0, 120)}`);
check('SEC-04 the new session works everywhere', (await call(changed.session, 'GET', '/documents')).status === 200);
const oldTokenAfter = await call(forcedToken, 'GET', '/auth/me');
check('SEC-04 sessions from before the change are signed out', oldTokenAfter.status === 401 && /session has ended/.test(oldTokenAfter.data.message), `${oldTokenAfter.status} ${oldTokenAfter.data.message}`);
const viewerRow = (await db.query(`SELECT "mustChangePassword", "passwordChangedAt" FROM "User" WHERE email = 'viewer@acme.com'`)).rows[0];
check('SEC-04 the requirement is cleared and the change time stored', viewerRow.mustChangePassword === false && viewerRow.passwordChangedAt !== null, JSON.stringify(viewerRow));
check('SEC-04 the old password no longer signs in', (await call(null, 'POST', '/auth/tenant/login', { subdomain: 'acme', email: 'viewer@acme.com', password: PASSWORD }, { 'x-forwarded-for': '198.51.100.162' })).status === 401);
const newLogin = await call(null, 'POST', '/auth/tenant/login', { subdomain: 'acme', email: 'viewer@acme.com', password: NEW_PASSWORD }, { 'x-forwarded-for': '198.51.100.163' });
check('SEC-04 the new password signs in without a further change', newLogin.status === 201 && newLogin.data.user?.mustChangePassword === false, newLogin.status);
const changeLog = (await db.query(`SELECT details FROM "AuditLog" WHERE action = 'PASSWORD_CHANGED' ORDER BY "createdAt" DESC LIMIT 1`)).rows[0];
check('SEC-04 the change is in the audit log', changeLog?.details?.required === true && typeof changeLog.details.address === 'string', JSON.stringify(changeLog));
const guessStatuses = [];
for (let i = 0; i < 6; i++) guessStatuses.push((await change(newLogin.session, `guess-${i}`, `${PASSWORD}-other`, '198.51.100.170')).status);
const viewerLock = (await db.query(`SELECT "lockedUntil" IS NOT NULL AS locked FROM "User" WHERE email = 'viewer@acme.com'`)).rows[0];
check('SEC-04 guessing the current password through change-password locks the account', guessStatuses.slice(0, 5).every((x) => x === 400) && guessStatuses[5] === 429 && viewerLock.locked, `${guessStatuses.join(',')} locked=${viewerLock.locked}`);

await db.end();
console.log(`\n==== ${out.pass} passed, ${out.fail.length} failed ====`);
if (out.fail.length) process.exit(1);
