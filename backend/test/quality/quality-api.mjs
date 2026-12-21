// Edge-case suite for audits, findings, and CAPA. Run against a fresh database (reset-db.sh + fixtures.mjs).
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(new URL('../../package.json', import.meta.url));
if (process.env.QUALITY_TEST_DB !== '1') {
  console.error('Refusing to run: this adds test companies and accounts. Point backend/.env at a throwaway database and set QUALITY_TEST_DB=1.');
  process.exit(1);
}
const pg = require('pg');

const API = process.env.API_URL ?? 'http://localhost:3000';
const results = { pass: 0, fail: 0, failures: [] };
let section = '';
const sectionStart = (name) => { section = name; console.log(`\n## ${name}`); };
function check(name, ok, detail = '') {
  if (ok) results.pass++;
  else { results.fail++; results.failures.push(`[${section}] ${name} ${detail}`); console.log(`FAIL ${name} ${detail}`); }
}
// A signed-in session as these tests carry it: "<session cookie>|<CSRF token>" (see test/security/README.md).
const auth = (session) => {
  if (!session) return {};
  const [cookie, csrf] = session.split('|');
  return { cookie, 'x-csrf-token': csrf };
};
const sessionOf = (res, data) => {
  const cookie = (res.headers.getSetCookie?.() ?? []).find((c) => c.startsWith('erp_session='));
  return cookie && data?.csrfToken ? `${cookie.split(';')[0]}|${data.csrfToken}` : undefined;
};
async function call(token, method, path, body, raw = false) {
  const headers = auth(token);
  let payload;
  if (method === 'GET') body = undefined;
  if (raw) payload = body; else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(API + path, { method, headers, body: payload });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, session: sessionOf(res, data) };
}
async function expect(name, promise, status, test) {
  const r = await promise;
  const okStatus = Array.isArray(status) ? status.includes(r.status) : r.status === status;
  check(`${name} -> ${status}`, okStatus, `got ${r.status} ${JSON.stringify(r.data).slice(0, 220)}`);
  if (okStatus && test) {
    let ok = false; try { ok = test(r.data); } catch (e) { ok = false; }
    check(`${name} (content)`, ok, JSON.stringify(r.data).slice(0, 300));
  }
  return r.data;
}
const msg = (r) => (typeof r?.message === 'string' ? r.message : JSON.stringify(r));

const db = new pg.Client({ connectionString: fs.readFileSync(new URL('../../.env', import.meta.url), 'utf8').match(/^DATABASE_URL=(.*)$/m)[1].replace(/"/g, '') });
await db.connect();
const count = async (table, where = 'true', params = []) => Number((await db.query(`SELECT count(*) FROM "${table}" WHERE ${where}`, params)).rows[0].count);

const login = async (email, subdomain = 'acme') => {
  const r = await call(null, 'POST', '/auth/tenant/login', { subdomain, email, password: process.env.SEED_PASSWORD });
  if (!r.session) throw new Error(`login failed for ${email}: ${JSON.stringify(r.data)}`);
  return r.session;
};
const idOf = async (email) => (await db.query('SELECT id FROM "User" WHERE email=$1', [email])).rows[0].id;
const day = (offset) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);
const year = new Date().getFullYear();

const T = {
  admin: await login('tenant.admin@acme.com'),
  mr: await login('management.rep@acme.com'),
  ceo: await login('ceo@acme.com'),
  qa: await login('qa.engineer@acme.com'),
  op: await login('operator@acme.com'),
  viewer: await login('viewer@acme.com'),
  gx: await login('admin@globex.com', 'globex'),
  gw: await login('worker@globex.com', 'globex'),
  pa: (await call(null, 'POST', '/auth/platform/login', { email: 'hamzakhannaghar1998@gmail.com', password: process.env.SEED_PASSWORD })).session,
};
const U = {
  admin: await idOf('tenant.admin@acme.com'), mr: await idOf('management.rep@acme.com'), ceo: await idOf('ceo@acme.com'),
  qa: await idOf('qa.engineer@acme.com'), op: await idOf('operator@acme.com'), suspended: await idOf('suspended@acme.com'),
  invited: await idOf('invited@acme.com'), gx: await idOf('admin@globex.com'), gw: await idOf('worker@globex.com'),
};
const acmeDoc = (await db.query(`SELECT id FROM "Document" WHERE "controlNumber"='QSP-ST-004'`)).rows[0].id;
const globexDoc = (await db.query(`SELECT id FROM "Document" WHERE "controlNumber"='GLX-QP-001'`)).rows[0].id;
const FAKE = '00000000-0000-4000-8000-000000000000';

const basePlan = (over = {}) => ({
  title: 'Purchasing audit', type: 'INTERNAL', scope: 'Purchasing', auditee: 'Purchasing', plannedStart: day(7),
  leadAuditorId: U.qa, teamMemberIds: [U.op], checklist: [{ clause: '8.4', requirement: 'Suppliers evaluated' }, { requirement: 'POs approved' }], ...over,
});
const plan = (token, over) => call(token, 'POST', '/audits', basePlan(over));
const finding = (token, over = {}) => call(token, 'POST', '/findings', { source: 'NONCONFORMANCE', severity: 'MINOR', title: 'Gauge overdue', description: 'G-12 out of calibration', ...over });

// ============================================================
sectionStart('A. Authentication and platform scope');
const endpoints = [
  ['GET', '/audits'], ['POST', '/audits'], ['GET', `/audits/${FAKE}`], ['PUT', `/audits/${FAKE}`], ['POST', `/audits/${FAKE}/start`],
  ['PUT', `/audits/${FAKE}/checklist/${FAKE}`], ['POST', `/audits/${FAKE}/report`], ['POST', `/audits/${FAKE}/close`], ['POST', `/audits/${FAKE}/cancel`],
  ['GET', '/findings'], ['POST', '/findings'], ['GET', `/findings/${FAKE}`], ['POST', `/findings/${FAKE}/close`], ['POST', `/findings/${FAKE}/capa`],
  ['PUT', `/capas/${FAKE}`], ['PUT', `/capas/${FAKE}/assignees`], ['POST', `/capas/${FAKE}/actions`], ['POST', `/capas/${FAKE}/actions/${FAKE}/complete`],
  ['POST', `/capas/${FAKE}/submit`], ['POST', `/capas/${FAKE}/verify`], ['GET', '/quality/my-work'], ['POST', `/files/findings/${FAKE}`],
];
for (const [method, path] of endpoints) {
  await expect(`no token ${method} ${path}`, call(null, method, path, {}), 401);
  await expect(`forged token ${method} ${path}`, call('abc.def.ghi', method, path, {}), 401);
}
for (const [method, path] of endpoints.filter(([, p]) => !p.startsWith('/files'))) {
  await expect(`platform admin ${method} ${path}`, call(T.pa, method, path, {}), 403);
}

// ============================================================
sectionStart('B. Audit plan validation');
const auditsBefore = await count('Audit');
for (const field of ['title', 'type', 'scope', 'auditee', 'plannedStart', 'leadAuditorId', 'checklist']) {
  const body = basePlan(); delete body[field];
  await expect(`missing ${field}`, call(T.mr, 'POST', '/audits', body), 400);
}
await expect('blank title (spaces)', plan(T.mr, { title: '   ' }), 400);
await expect('blank scope (tabs/newlines)', plan(T.mr, { scope: '\n\t ' }), 400);
await expect('blank auditee', plan(T.mr, { auditee: '  ' }), 400);
await expect('title over 200 chars', plan(T.mr, { title: 'x'.repeat(201) }), 400);
await expect('bad type', plan(T.mr, { type: 'SURPRISE' }), 400);
await expect('impossible date 2026-02-30', plan(T.mr, { plannedStart: `${year}-02-30` }), 400);
await expect('garbage date', plan(T.mr, { plannedStart: 'next tuesday' }), 400);
await expect('end before start', plan(T.mr, { plannedStart: day(10), plannedEnd: day(9) }), 400);
await expect('empty checklist', plan(T.mr, { checklist: [] }), 400);
await expect('checklist not an array', plan(T.mr, { checklist: 'question' }), 400);
await expect('blank checklist question', plan(T.mr, { checklist: [{ requirement: '  ' }] }), 400);
await expect('checklist over 200 items', plan(T.mr, { checklist: Array.from({ length: 201 }, (_, i) => ({ requirement: `Q${i}` })) }), 400);
await expect('lead not a uuid', plan(T.mr, { leadAuditorId: 'bob' }), 400);
await expect('lead unknown', plan(T.mr, { leadAuditorId: FAKE }), 400);
await expect('lead from another company', plan(T.mr, { leadAuditorId: U.gx }), 400);
await expect('lead suspended', plan(T.mr, { leadAuditorId: U.suspended }), 400);
await expect('team member from another company', plan(T.mr, { teamMemberIds: [U.gw] }), 400);
await expect('team member suspended', plan(T.mr, { teamMemberIds: [U.suspended] }), 400);
await expect('team id not uuid', plan(T.mr, { teamMemberIds: ['x'] }), 400);
await expect('team over 20', plan(T.mr, { teamMemberIds: Array(21).fill(U.op) }), 400);
check('no audit rows created by rejected requests', (await count('Audit')) === auditsBefore);
await expect('plain user cannot plan', plan(T.ceo), 403);
await expect('team-to-be member cannot plan', plan(T.op), 403);
await expect('globex QL cannot use acme people', plan(T.gx, { leadAuditorId: U.qa, teamMemberIds: [] }), 400);
const sameDay = await expect('end == start allowed, past start allowed (recording a past audit)', plan(T.mr, { plannedStart: day(-30), plannedEnd: day(-30) }), 201);
const deduped = await expect('lead repeated in team + duplicates deduped; invited person allowed; whitespace trimmed', plan(T.admin, {
  title: '  Trimmed title  ', teamMemberIds: [U.qa, U.op, U.op, U.invited], checklist: [{ clause: '  ', requirement: '  Q1  ' }],
}), 201, (a) => a.team.length === 2 && a.title === 'Trimmed title' && a.checklist[0].requirement === 'Q1' && a.checklist[0].clause === null);
await expect('unknown properties ignored', plan(T.mr, { tenantId: FAKE, status: 'CLOSED', reference: 'HACK' }), 201,
  (a) => a.status === 'PLANNED' && a.reference !== 'HACK' && a.reference.startsWith(`AUD-${year}-`));

// ============================================================
sectionStart('C. Audit lifecycle, roles, and checklist');
const notesBefore = await count('Notification', `"userId"=$1 AND type='QUALITY_AUDIT'`, [U.ceo]);
const audit = await expect('MR plans audit led by QA with operator', plan(T.mr, { title: 'Stores audit' }), 201);
const audit2 = await expect('second audit', plan(T.mr, { title: 'Disposable' }), 201);
check('references differ and are sequential', Number(audit2.reference.slice(-3)) === Number(audit.reference.slice(-3)) + 1, `${audit.reference} ${audit2.reference}`);
await expect('GET audit by plain user (read is open to the company)', call(T.ceo, 'GET', `/audits/${audit.id}`), 200);
await expect('GET unknown audit', call(T.mr, 'GET', `/audits/${FAKE}`), 404);
await expect('GET non-uuid audit id', call(T.mr, 'GET', '/audits/123'), 400);
// Edit
await expect('plain user cannot edit', call(T.ceo, 'PUT', `/audits/${audit.id}`, basePlan()), 403);
await expect('lead auditor (not QL) cannot edit plan', call(T.qa, 'PUT', `/audits/${audit.id}`, basePlan()), 403);
const edited = await expect('QL edits plan: new team + checklist', call(T.admin, 'PUT', `/audits/${audit.id}`, basePlan({ title: 'Stores audit', teamMemberIds: [U.op, U.ceo], checklist: [{ requirement: 'A' }, { requirement: 'B' }, { requirement: 'C' }] })), 200,
  (a) => a.team.length === 2 && a.checklist.length === 3 && a.checklist.map((i) => i.requirement).join('') === 'ABC');
check('newly added team member (CEO) notified on edit', (await count('Notification', `"userId"=$1 AND type='QUALITY_AUDIT'`, [U.ceo])) === notesBefore + 1);
await expect('edit with invalid plan rejected and plan unchanged', call(T.admin, 'PUT', `/audits/${audit.id}`, basePlan({ teamMemberIds: [U.suspended] })), 400);
check('plan unchanged after rejected edit', (await count('AuditChecklistItem', '"auditId"=$1', [audit.id])) === 3 && (await count('AuditTeamMember', '"auditId"=$1', [audit.id])) === 2);
const items = edited.checklist;
// Before start
await expect('checklist before start', call(T.qa, 'PUT', `/audits/${audit.id}/checklist/${items[0].id}`, { result: 'CONFORMS' }), 409);
await expect('report before start', call(T.qa, 'POST', `/audits/${audit.id}/report`, { conclusion: 'x' }), 409);
await expect('close before start', call(T.qa, 'POST', `/audits/${audit.id}/close`), 409);
await expect('audit finding before start', finding(T.qa, { source: 'AUDIT', auditId: audit.id }), 409);
// Start
await expect('team member (not lead) cannot start', call(T.op, 'POST', `/audits/${audit.id}/start`), 403);
await expect('plain non-team user cannot start', call(T.viewer, 'POST', `/audits/${audit.id}/start`), 403);
await expect('other company cannot start', call(T.gw, 'POST', `/audits/${audit.id}/start`), 404);
await expect('lead auditor starts', call(T.qa, 'POST', `/audits/${audit.id}/start`), 201, (a) => a.status === 'IN_PROGRESS' && a.startedAt);
await expect('start twice', call(T.qa, 'POST', `/audits/${audit.id}/start`), 409);
await expect('edit after start', call(T.admin, 'PUT', `/audits/${audit.id}`, basePlan()), 409);
// Checklist
const item = (i) => `/audits/${audit.id}/checklist/${items[i].id}`;
await expect('team member records', call(T.op, 'PUT', item(0), { result: 'CONFORMS' }), 200);
await expect('team member added on edit records', call(T.ceo, 'PUT', item(0), { notes: 'x' }), 200);
await expect('plain non-team user cannot record', call(T.viewer, 'PUT', item(0), { notes: 'x' }), 403);
await expect('QL (not on team) may record', call(T.mr, 'PUT', item(0), { result: 'CONFORMS' }), 200);
await expect('invalid result', call(T.qa, 'PUT', item(0), { result: 'MAYBE' }), 400);
await expect('unknown item', call(T.qa, 'PUT', `/audits/${audit.id}/checklist/${FAKE}`, { result: 'CONFORMS' }), 404);
await expect('item of another audit', call(T.qa, 'PUT', `/audits/${audit.id}/checklist/${audit2.checklist[0].id}`, { result: 'CONFORMS' }), 404);
await expect('non-uuid item', call(T.qa, 'PUT', `/audits/${audit.id}/checklist/abc`, { result: 'CONFORMS' }), 400);
await expect('clear result with null', call(T.qa, 'PUT', item(0), { result: null }), 200, (i) => i.result === null);
await expect('notes only keeps result', call(T.qa, 'PUT', item(1), { result: 'NONCONFORMITY' }), 200);
await expect('notes only', call(T.qa, 'PUT', item(1), { notes: 'Two POs unsigned' }), 200, (i) => i.result === 'NONCONFORMITY' && i.notes === 'Two POs unsigned');
await expect('notes over 10000 chars', call(T.qa, 'PUT', item(1), { notes: 'x'.repeat(10001) }), 400);
// Report preconditions
await expect('report blocked: unanswered', call(T.qa, 'POST', `/audits/${audit.id}/report`, { conclusion: 'x' }), 409, (r) => /result/.test(msg(r)));
await call(T.qa, 'PUT', item(0), { result: 'CONFORMS' });
await call(T.qa, 'PUT', item(2), { result: 'OBSERVATION' });
await expect('report blocked: NC without finding', call(T.qa, 'POST', `/audits/${audit.id}/report`, { conclusion: 'x' }), 409, (r) => /finding/.test(msg(r)));
// Audit findings
await expect('audit finding without auditId', finding(T.qa, { source: 'AUDIT' }), 400);
await expect('audit finding on unknown audit', finding(T.qa, { source: 'AUDIT', auditId: FAKE }), 404);
await expect('audit finding with item of other audit', finding(T.qa, { source: 'AUDIT', auditId: audit.id, checklistItemId: audit2.checklist[0].id }), 400);
const gwFinding = await call(T.gw, 'POST', '/findings', { source: 'AUDIT', severity: 'MINOR', title: 't', description: 'd', auditId: audit.id });
check('other company cannot raise on this audit -> 404', gwFinding.status === 404, gwFinding.status);
await expect('plain user not on team cannot raise audit finding', finding(T.viewer, { source: 'AUDIT', auditId: audit.id }), 403);
await expect('team member raises an observation finding', finding(T.ceo, { source: 'AUDIT', severity: 'OBSERVATION', auditId: audit.id, checklistItemId: items[2].id }), 201);
const nc = await expect('lead raises NC finding', finding(T.qa, { source: 'AUDIT', severity: 'MAJOR', auditId: audit.id, checklistItemId: items[1].id, title: 'POs not approved' }), 201,
  (f) => f.reference.startsWith(`AF-${year}-`) && f.audit.id === audit.id && f.checklistItem.id === items[1].id);
await expect('result with a finding cannot change to conforms', call(T.qa, 'PUT', item(1), { result: 'CONFORMS' }), 409);
await expect('result with a finding cannot be cleared', call(T.qa, 'PUT', item(1), { result: null }), 409);
await expect('result with a finding may change NC -> observation', call(T.qa, 'PUT', item(1), { result: 'OBSERVATION' }), 200);
await call(T.qa, 'PUT', item(1), { result: 'NONCONFORMITY' });
await expect('report needs conclusion', call(T.qa, 'POST', `/audits/${audit.id}/report`, {}), 400);
await expect('report blank conclusion', call(T.qa, 'POST', `/audits/${audit.id}/report`, { conclusion: '   ' }), 400);
await expect('team member (not lead) cannot issue report', call(T.op, 'POST', `/audits/${audit.id}/report`, { conclusion: 'x' }), 403);
await expect('cancel with findings blocked', call(T.mr, 'POST', `/audits/${audit.id}/cancel`, { reason: 'x' }), 409);
await expect('observation without finding is fine; report issued', call(T.qa, 'POST', `/audits/${audit.id}/report`, { conclusion: 'Mostly effective' }), 201, (a) => a.status === 'REPORTED' && a.conclusion === 'Mostly effective');
await expect('report twice', call(T.qa, 'POST', `/audits/${audit.id}/report`, { conclusion: 'x' }), 409);
await expect('checklist after report', call(T.qa, 'PUT', item(0), { notes: 'late' }), 409);
await expect('finding after report', finding(T.qa, { source: 'AUDIT', auditId: audit.id }), 409);
await expect('cancel after report', call(T.mr, 'POST', `/audits/${audit.id}/cancel`, { reason: 'x' }), 409);
await expect('close with open findings', call(T.qa, 'POST', `/audits/${audit.id}/close`), 409);
// Cancel paths
await expect('cancel needs reason', call(T.mr, 'POST', `/audits/${audit2.id}/cancel`, {}), 400);
await expect('cancel blank reason', call(T.mr, 'POST', `/audits/${audit2.id}/cancel`, { reason: '  ' }), 400);
await expect('lead auditor (not QL) cannot cancel', call(T.qa, 'POST', `/audits/${audit2.id}/cancel`, { reason: 'x' }), 403);
await call(T.qa, 'POST', `/audits/${audit2.id}/start`);
await call(T.qa, 'PUT', `/audits/${audit2.id}/checklist/${audit2.checklist[0].id}`, { result: 'CONFORMS' });
await expect('cancel in progress (results, no findings)', call(T.mr, 'POST', `/audits/${audit2.id}/cancel`, { reason: 'Auditee unavailable' }), 201, (a) => a.status === 'CANCELLED' && a.cancelReason === 'Auditee unavailable');
for (const [what, p, body] of [['start', 'start', {}], ['report', 'report', { conclusion: 'x' }], ['close', 'close', {}], ['cancel', 'cancel', { reason: 'x' }]]) {
  await expect(`${what} cancelled audit`, call(T.mr, 'POST', `/audits/${audit2.id}/${p}`, body), 409);
}
await expect('edit cancelled audit', call(T.mr, 'PUT', `/audits/${audit2.id}`, basePlan()), 409);
// Audit with no findings: report then close straight away
const clean = await plan(T.mr, { checklist: [{ requirement: 'Only' }] });
await call(T.mr, 'POST', `/audits/${clean.data.id}/start`);
await call(T.mr, 'PUT', `/audits/${clean.data.id}/checklist/${clean.data.checklist[0].id}`, { result: 'NOT_APPLICABLE' });
await call(T.mr, 'POST', `/audits/${clean.data.id}/report`, { conclusion: 'Nothing found' });
await expect('audit with no findings closes right after report', call(T.mr, 'POST', `/audits/${clean.data.id}/close`), 201, (a) => a.status === 'CLOSED' && a.closedAt);
await expect('close twice', call(T.mr, 'POST', `/audits/${clean.data.id}/close`), 409);

// ============================================================
sectionStart('D. Findings from other sources');
await expect('complaint needs customer', finding(T.op, { source: 'CUSTOMER_COMPLAINT' }), 400);
await expect('complaint blank customer', finding(T.op, { source: 'CUSTOMER_COMPLAINT', externalParty: '  ' }), 400);
await expect('supplier issue needs supplier', finding(T.op, { source: 'SUPPLIER_ISSUE' }), 400);
await expect('bad source', finding(T.op, { source: 'RUMOUR' }), 400);
await expect('bad severity', finding(T.op, { severity: 'CRITICAL' }), 400);
await expect('blank title', finding(T.op, { title: ' ' }), 400);
await expect('blank description', finding(T.op, { description: ' ' }), 400);
await expect('non-audit linked to audit', finding(T.op, { auditId: audit.id }), 400);
await expect('non-audit with checklist item', finding(T.op, { checklistItemId: items[0].id }), 400);
await expect('document of other company', finding(T.op, { documentId: globexDoc }), 404);
await expect('unknown document', finding(T.op, { documentId: FAKE }), 404);
const cc = await expect('operator logs complaint with document', finding(T.op, { source: 'CUSTOMER_COMPLAINT', severity: 'MAJOR', externalParty: ' Gulf Drilling ', documentId: acmeDoc, title: 'Wrong thread' }), 201,
  (f) => f.reference === `CC-${year}-001` && f.externalParty === 'Gulf Drilling' && f.document.id === acmeDoc && f.status === 'OPEN');
const si = await expect('supplier issue', finding(T.op, { source: 'SUPPLIER_ISSUE', externalParty: 'SteelCo', title: 'Missing MTC' }), 201, (f) => f.reference === `SI-${year}-001`);
const ncA = await expect('nonconformance', finding(T.op), 201, (f) => f.reference === `NC-${year}-001` && f.externalParty === null);
const ncB = await expect('second nonconformance', finding(T.op), 201, (f) => f.reference === `NC-${year}-002`);
await expect('complaint by other company numbered separately', call(T.gw, 'POST', '/findings', { source: 'CUSTOMER_COMPLAINT', severity: 'MINOR', title: 't', description: 'd', externalParty: 'X', documentId: globexDoc }), 201, (f) => f.reference === `CC-${year}-001`);
await expect('acme list excludes globex', call(T.op, 'GET', '/findings'), 200, (list) => list.length === 6 && list.every((f) => f.reference && !f.title.includes('globex')));
await expect('globex list has only its own', call(T.gw, 'GET', '/findings'), 200, (list) => list.length === 1);
await expect('permissions for plain user', call(T.op, 'GET', `/findings/${cc.id}`), 200, (f) => !f.permissions.openCapa && !f.permissions.closeWithoutCapa && !f.permissions.verify);
await expect('permissions for QL', call(T.mr, 'GET', `/findings/${cc.id}`), 200, (f) => f.permissions.openCapa && f.permissions.closeWithoutCapa);

// Close without CAPA
await expect('plain user cannot close', call(T.op, 'POST', `/findings/${ncB.id}/close`, { note: 'x' }), 403);
await expect('blank note', call(T.mr, 'POST', `/findings/${ncB.id}/close`, { note: '  ' }), 400);
await expect('QL closes without CAPA', call(T.mr, 'POST', `/findings/${ncB.id}/close`, { note: 'Duplicate of NC-001' }), 201, (f) => f.status === 'CLOSED' && f.closureNote === 'Duplicate of NC-001');
await expect('close twice', call(T.mr, 'POST', `/findings/${ncB.id}/close`, { note: 'x' }), 409);
await expect('open CAPA on closed finding', call(T.mr, 'POST', `/findings/${ncB.id}/capa`, { ownerId: U.ceo, verifierId: U.admin, dueDate: day(10) }), 409);

// ============================================================
sectionStart('E. CAPA');
const open = (id, over = {}) => call(T.mr, 'POST', `/findings/${id}/capa`, { ownerId: U.ceo, verifierId: U.admin, dueDate: day(20), ...over });
await expect('plain user cannot open', call(T.op, 'POST', `/findings/${nc.id}/capa`, { ownerId: U.ceo, verifierId: U.admin, dueDate: day(20) }), 403);
await expect('owner == verifier', open(nc.id, { verifierId: U.ceo }), 400);
await expect('owner other company', open(nc.id, { ownerId: U.gw }), 400);
await expect('verifier suspended', open(nc.id, { verifierId: U.suspended }), 400);
await expect('due date in the past', open(nc.id, { dueDate: day(-3) }), 400);
await expect('impossible due date', open(nc.id, { dueDate: `${year}-02-30` }), 400);
await expect('missing owner', call(T.mr, 'POST', `/findings/${nc.id}/capa`, { verifierId: U.admin, dueDate: day(5) }), 400);
check('no CAPA rows from rejected opens', (await count('Capa')) === 0);
const opened = await expect('QL opens CAPA (due today allowed)', open(nc.id, { dueDate: day(0) }), 201,
  (f) => f.status === 'CAPA_IN_PROGRESS' && f.capa.reference === `CAPA-${year}-001` && f.capa.status === 'OPEN');
const capa = opened.capa;
await expect('open twice', open(nc.id), 409);
await expect('close finding that has CAPA', call(T.mr, 'POST', `/findings/${nc.id}/close`, { note: 'x' }), 409);
const P = `/capas/${capa.id}`;
// Update
await expect('plain user cannot update', call(T.op, 'PUT', P, { containment: 'x' }), 403);
await expect('non-involved user cannot update', call(T.viewer, 'PUT', P, { containment: 'x' }), 403);
await expect('owner cannot change due date', call(T.ceo, 'PUT', P, { dueDate: day(30) }), 403);
await expect('QL due date in the past', call(T.mr, 'PUT', P, { dueDate: day(-2) }), 400);
await expect('QL changes due date', call(T.mr, 'PUT', P, { dueDate: day(30) }), 200, (f) => f.capa.dueDate.startsWith(day(30)));
await expect('owner records containment, whitespace-only root cause stored as empty', call(T.ceo, 'PUT', P, { containment: 'Quarantine', rootCause: '   ' }), 200, (f) => f.capa.containment === 'Quarantine' && !f.capa.rootCause);
await expect('containment over 10000 chars', call(T.ceo, 'PUT', P, { containment: 'x'.repeat(10001) }), 400);
// Actions
const act = (token, over = {}) => call(token, 'POST', `${P}/actions`, { type: 'CORRECTIVE', description: 'Add approval step', ownerId: U.op, dueDate: day(10), ...over });
await expect('plain user cannot add action', act(T.op), 403);
await expect('bad action type', act(T.ceo, { type: 'WISH' }), 400);
await expect('blank action description', act(T.ceo, { description: '  ' }), 400);
await expect('action owner other company', act(T.ceo, { ownerId: U.gw }), 400);
await expect('action owner suspended', act(T.ceo, { ownerId: U.suspended }), 400);
await expect('action due in the past', act(T.ceo, { dueDate: day(-3) }), 400);
const withCorrection = await expect('owner adds correction (owner: operator)', act(T.ceo, { type: 'CORRECTION', description: 'Sign the two POs' }), 201);
const a1 = withCorrection.capa.actions[0];
await expect('action owner sees complete permission', call(T.op, 'GET', `/findings/${nc.id}`), 200, (f) => f.permissions.completeActionIds.includes(a1.id) && !f.permissions.editCapa);
await expect('action owner (not CAPA owner) cannot add actions', act(T.op), 403);
await expect('action owner cannot edit investigation', call(T.op, 'PUT', P, { rootCause: 'x' }), 403);
await expect('submit: missing root cause & corrective & completion', call(T.ceo, 'POST', `${P}/submit`), 409, (r) => /root cause/.test(msg(r)) && /corrective/.test(msg(r)));
await call(T.ceo, 'PUT', P, { rootCause: 'No approval step in ERP', rootCauseMethod: '5 Whys' });
const withCorrective = await act(T.ceo, { ownerId: U.qa });
const a2 = withCorrective.data.capa.actions[1];
await expect('submit: incomplete actions', call(T.ceo, 'POST', `${P}/submit`), 409, (r) => /Complete all actions/.test(msg(r)));
await expect('unrelated user cannot complete', call(T.viewer, 'POST', `${P}/actions/${a2.id}/complete`, {}), 403);
await expect('CAPA owner completes another owner\'s action', call(T.ceo, 'POST', `${P}/actions/${a2.id}/complete`, {}), 201);
await expect('complete twice', call(T.ceo, 'POST', `${P}/actions/${a2.id}/complete`, {}), 409);
await expect('QL completes action', call(T.admin, 'POST', `${P}/actions/${a1.id}/complete`, {}), 201);
await expect('unknown action', call(T.ceo, 'POST', `${P}/actions/${FAKE}/complete`, {}), 404);
await expect('submit by plain user', call(T.op, 'POST', `${P}/submit`), 403);
await expect('submit by verifier (who is QL: allowed)', call(T.admin, 'POST', `${P}/submit`), 201, (f) => f.capa.status === 'PENDING_VERIFICATION');
// Pending
await expect('update while pending', call(T.ceo, 'PUT', P, { containment: 'y' }), 409);
await expect('add action while pending', act(T.ceo), 409);
await expect('submit twice', call(T.ceo, 'POST', `${P}/submit`), 409);
await expect('QL (not verifier) cannot verify', call(T.mr, 'POST', `${P}/verify`, { effective: true }), 403);
await expect('owner cannot verify', call(T.ceo, 'POST', `${P}/verify`, { effective: true }), 403);
await expect('verify without effective flag', call(T.admin, 'POST', `${P}/verify`, {}), 400);
await expect('effective as string', call(T.admin, 'POST', `${P}/verify`, { effective: 'yes' }), 400);
await expect('not effective needs note', call(T.admin, 'POST', `${P}/verify`, { effective: false }), 400);
await expect('not effective blank note', call(T.admin, 'POST', `${P}/verify`, { effective: false, note: '  ' }), 400);
await expect('verifier returns', call(T.admin, 'POST', `${P}/verify`, { effective: false, note: 'Third PO still unsigned' }), 201,
  (f) => f.capa.status === 'OPEN' && f.status === 'CAPA_IN_PROGRESS' && f.capa.effectivenessNote === 'Third PO still unsigned' && !f.capa.submittedAt);
await expect('verify when open', call(T.admin, 'POST', `${P}/verify`, { effective: true }), 409);
// Reassign
await expect('plain user cannot reassign', call(T.ceo, 'PUT', `${P}/assignees`, { verifierId: U.mr }), 403);
await expect('reassign to same person as owner', call(T.mr, 'PUT', `${P}/assignees`, { verifierId: U.ceo }), 400);
await expect('reassign to suspended', call(T.mr, 'PUT', `${P}/assignees`, { ownerId: U.suspended }), 400);
await expect('reassign empty body', call(T.mr, 'PUT', `${P}/assignees`, {}), 400);
const resubmit = await act(T.ceo, { type: 'PREVENTIVE', ownerId: U.ceo });
await call(T.ceo, 'POST', `${P}/actions/${resubmit.data.capa.actions[2].id}/complete`, { note: '  done  ' });
await expect('resubmit', call(T.ceo, 'POST', `${P}/submit`), 201);
await expect('QL reassigns verifier while pending', call(T.mr, 'PUT', `${P}/assignees`, { verifierId: U.qa }), 200, (f) => f.capa.verifier.id === U.qa);
check('new verifier notified', (await count('Notification', `"userId"=$1 AND type='CAPA'`, [U.qa])) >= 1);
await expect('old verifier can no longer verify', call(T.admin, 'POST', `${P}/verify`, { effective: true }), 403);
await expect('owner cannot be made verifier via swap', call(T.mr, 'PUT', `${P}/assignees`, { ownerId: U.qa }), 400);
const closed = await expect('new verifier closes as effective', call(T.qa, 'POST', `${P}/verify`, { effective: true, note: '  ' }), 201,
  (f) => f.capa.status === 'CLOSED' && f.status === 'CLOSED' && f.closedAt && f.capa.verifiedAt && f.capa.effectivenessNote === null);
for (const [name, p, method, body] of [['update', P, 'PUT', { containment: 'z' }], ['add action', `${P}/actions`, 'POST', { type: 'CORRECTIVE', description: 'x', ownerId: U.op, dueDate: day(3) }],
  ['submit', `${P}/submit`, 'POST'], ['reassign', `${P}/assignees`, 'PUT', { ownerId: U.op }]]) {
  await expect(`${name} on closed CAPA`, call(T.mr, method, p, body), 409);
}
await expect('verify on closed CAPA by its verifier', call(T.qa, 'POST', `${P}/verify`, { effective: true }), 409);
check('completion note trimmed', closed.capa.actions[2].completionNote === 'done');
await expect('audit closes now its findings are closed', call(T.qa, 'POST', `/audits/${audit.id}/close`), 409); // ceo's finding still open
const ceoFinding = (await call(T.mr, 'GET', '/findings')).data.find((f) => f.audit?.id === audit.id && f.status === 'OPEN');
await call(T.mr, 'POST', `/findings/${ceoFinding.id}/close`, { note: 'Observation only' });
await expect('audit closes after last finding closed', call(T.qa, 'POST', `/audits/${audit.id}/close`), 201);

// ============================================================
sectionStart('F. Live role and account changes');
await db.query(`UPDATE "User" SET designation='Quality Engineer' WHERE id=$1`, [U.mr]);
await expect('demoted MR can no longer open CAPA (same token)', open(cc.id), 403);
await expect('demoted MR can no longer plan', plan(T.mr), 403);
await db.query(`UPDATE "User" SET designation='Management Representative' WHERE id=$1`, [U.mr]);
await expect('restored MR can open CAPA again', open(cc.id, { ownerId: U.op, verifierId: U.qa }), 201);
await db.query(`UPDATE "User" SET status='SUSPENDED' WHERE id=$1`, [U.op]);
await expect('suspended user token rejected', call(T.op, 'GET', '/findings'), 401);
const ccCapa = (await call(T.mr, 'GET', `/findings/${cc.id}`)).data.capa;
await expect('QL can act on CAPA owned by suspended user', call(T.mr, 'PUT', `/capas/${ccCapa.id}`, { containment: 'Recalled batch' }), 200);
await expect('QL reassigns owner away from suspended user', call(T.mr, 'PUT', `/capas/${ccCapa.id}/assignees`, { ownerId: U.ceo }), 200, (f) => f.capa.owner.id === U.ceo);
await db.query(`UPDATE "User" SET status='ACTIVE' WHERE id=$1`, [U.op]);
T.op = await login('operator@acme.com');

// ============================================================
sectionStart('G. Cross-company isolation');
const acmeCapa = ccCapa.id;
const acmeAction = closed.capa.actions[0].id;
for (const [method, path, body] of [
  ['GET', `/audits/${audit.id}`], ['PUT', `/audits/${sameDay.id}`, basePlan({ leadAuditorId: U.gw, teamMemberIds: [] })], ['POST', `/audits/${sameDay.id}/start`],
  ['PUT', `/audits/${audit.id}/checklist/${items[0].id}`, { notes: 'x' }], ['POST', `/audits/${audit.id}/report`, { conclusion: 'x' }],
  ['POST', `/audits/${audit.id}/close`], ['POST', `/audits/${sameDay.id}/cancel`, { reason: 'x' }],
  ['GET', `/findings/${cc.id}`], ['POST', `/findings/${si.id}/close`, { note: 'x' }], ['POST', `/findings/${si.id}/capa`, { ownerId: U.gw, verifierId: U.gx, dueDate: day(5) }],
  ['PUT', `/capas/${acmeCapa}`, { containment: 'x' }], ['PUT', `/capas/${acmeCapa}/assignees`, { ownerId: U.gw }],
  ['POST', `/capas/${acmeCapa}/actions`, { type: 'CORRECTIVE', description: 'x', ownerId: U.gw, dueDate: day(5) }],
  ['POST', `/capas/${capa.id}/actions/${acmeAction}/complete`, {}], ['POST', `/capas/${acmeCapa}/submit`], ['POST', `/capas/${acmeCapa}/verify`, { effective: true }],
]) {
  await expect(`globex QL ${method} ${path.replace(/[0-9a-f-]{36}/g, ':id')}`, call(T.gx, method, path, body), 404);
}
await expect('globex audit list empty', call(T.gx, 'GET', '/audits'), 200, (list) => list.length === 0);
await expect('globex my-work empty of acme items', call(T.gx, 'GET', '/quality/my-work'), 200, (w) => w.awaitingDecision.every((f) => f.reference === `CC-${year}-001`) && w.awaitingDecision.length === 1);
check('si unchanged after globex attempts', (await db.query('SELECT status FROM "Finding" WHERE id=$1', [si.id])).rows[0].status === 'OPEN');

// ============================================================
sectionStart('H. Concurrency');
const many = await Promise.all(Array.from({ length: 20 }, () => finding(T.qa)));
check('20 parallel findings all created', many.every((r) => r.status === 201), many.map((r) => r.status).join(','));
const refs = many.map((r) => r.data.reference);
check('20 parallel findings have unique references', new Set(refs).size === 20, refs.join(','));
const manyAudits = await Promise.all(Array.from({ length: 10 }, () => plan(T.mr)));
check('10 parallel audits created with unique references', manyAudits.every((r) => r.status === 201) && new Set(manyAudits.map((r) => r.data.reference)).size === 10, manyAudits.map((r) => r.status).join(','));
const target = many[0].data.id;
const opens = await Promise.all(Array.from({ length: 6 }, () => open(target)));
check('6 parallel CAPA opens: exactly one succeeds, rest 409', opens.filter((r) => r.status === 201).length === 1 && opens.filter((r) => r.status === 409).length === 5, opens.map((r) => r.status).join(','));
check('only one CAPA exists for the finding', (await count('Capa', '"findingId"=$1', [target])) === 1);
const racer = many[1].data.id;
const closeVsOpen = await Promise.all([call(T.mr, 'POST', `/findings/${racer}/close`, { note: 'n/a' }), open(racer), call(T.admin, 'POST', `/findings/${racer}/close`, { note: 'n/a' }), open(racer)]);
const finalRacer = (await call(T.mr, 'GET', `/findings/${racer}`)).data;
check('close vs open race: exactly one wins and state is consistent', closeVsOpen.filter((r) => r.status === 201).length === 1 && ((finalRacer.status === 'CLOSED') === !finalRacer.capa), closeVsOpen.map((r) => r.status).join(','));
const raceCapa = opens.find((r) => r.status === 201).data.capa;
const RP = `/capas/${raceCapa.id}`;
await call(T.ceo, 'PUT', RP, { containment: 'c', rootCause: 'r' });
await call(T.ceo, 'POST', `${RP}/actions`, { type: 'CORRECTIVE', description: 'x', ownerId: U.ceo, dueDate: day(3) });
const raceAction = (await call(T.ceo, 'GET', `/findings/${target}`)).data.capa.actions[0].id;
const completes = await Promise.all(Array.from({ length: 5 }, () => call(T.ceo, 'POST', `${RP}/actions/${raceAction}/complete`, {})));
check('5 parallel completes: exactly one 201', completes.filter((r) => r.status === 201).length === 1, completes.map((r) => r.status).join(','));
const submits = await Promise.all(Array.from({ length: 5 }, () => call(T.ceo, 'POST', `${RP}/submit`)));
check('5 parallel submits: exactly one 201', submits.filter((r) => r.status === 201).length === 1, submits.map((r) => r.status).join(','));
const verifies = await Promise.all([true, false, true, false].map((effective) => call(T.admin, 'POST', `${RP}/verify`, { effective, note: 'n' })));
check('4 parallel verifies (mixed): exactly one wins', verifies.filter((r) => r.status === 201).length === 1, verifies.map((r) => r.status).join(','));
const raceAudit = manyAudits[0].data;
const starts = await Promise.all(Array.from({ length: 5 }, () => call(T.qa, 'POST', `/audits/${raceAudit.id}/start`)));
check('5 parallel starts: exactly one 201', starts.filter((r) => r.status === 201).length === 1, starts.map((r) => r.status).join(','));
await Promise.all(raceAudit.checklist.map((i) => call(T.qa, 'PUT', `/audits/${raceAudit.id}/checklist/${i.id}`, { result: 'CONFORMS' })));
const reportVsCancel = await Promise.all([call(T.qa, 'POST', `/audits/${raceAudit.id}/report`, { conclusion: 'ok' }), call(T.mr, 'POST', `/audits/${raceAudit.id}/cancel`, { reason: 'x' }), call(T.qa, 'POST', `/audits/${raceAudit.id}/report`, { conclusion: 'ok' })]);
check('report vs cancel race: exactly one wins', reportVsCancel.filter((r) => r.status === 201).length === 1, reportVsCancel.map((r) => r.status).join(','));
const audit3 = (await plan(T.mr, { checklist: [{ requirement: 'Q' }] })).data;
await call(T.qa, 'POST', `/audits/${audit3.id}/start`);
await call(T.qa, 'PUT', `/audits/${audit3.id}/checklist/${audit3.checklist[0].id}`, { result: 'OBSERVATION' });
const findingVsReport = await Promise.all([
  call(T.qa, 'POST', `/audits/${audit3.id}/report`, { conclusion: 'ok' }),
  finding(T.qa, { source: 'AUDIT', auditId: audit3.id, checklistItemId: audit3.checklist[0].id }),
]);
const a3 = (await call(T.mr, 'GET', `/audits/${audit3.id}`)).data;
const lateFinding = findingVsReport[1].status === 201 && findingVsReport[0].status === 201 && new Date(findingVsReport[1].data.raisedAt) > new Date(a3.reportIssuedAt);
check('finding vs report race: no finding added after the report', !lateFinding, findingVsReport.map((r) => r.status).join(','));

// ============================================================
sectionStart('I. Evidence files');
const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4b00000000049454e44ae426082', 'hex');
const upload = (token, id, buf, type, name) => { const f = new FormData(); if (buf) f.append('file', new Blob([buf], { type }), name); return call(token, 'POST', `/files/findings/${id}`, f, true); };
const pdfUp = await expect('plain user uploads PDF to open finding', upload(T.op, si.id, pdf, 'application/pdf', 'mtc.pdf'), 201);
await expect('PNG upload', upload(T.op, si.id, png, 'image/png', 'photo.png'), 201);
await expect('text file rejected', upload(T.op, si.id, Buffer.from('hello'), 'text/plain', 'a.txt'), 400);
await expect('text disguised as PDF rejected', upload(T.op, si.id, Buffer.from('not a pdf at all'), 'application/pdf', 'fake.pdf'), 400);
await expect('no file', upload(T.op, si.id, null), 400);
await expect('over 10 MB', upload(T.op, si.id, Buffer.concat([pdf, Buffer.alloc(10 * 1024 * 1024 + 10)]), 'application/pdf', 'big.pdf'), 413);
await expect('closed finding', upload(T.op, nc.id, pdf, 'application/pdf', 'late.pdf'), 409);
await expect('unknown finding', upload(T.op, FAKE, pdf, 'application/pdf', 'x.pdf'), 404);
await expect('other company finding', upload(T.gw, si.id, pdf, 'application/pdf', 'x.pdf'), 404);
await expect('path-like filename is neutralised', upload(T.op, si.id, pdf, 'application/pdf', '../../etc/passwd.pdf'), 201, (f) => !f.originalName.includes('/') && !('storageKey' in f));
await expect('finding lists 3 files', call(T.op, 'GET', `/findings/${si.id}`), 200, (f) => f.files.length === 3);
const dl = await fetch(`${API}/files/${pdfUp.id}/download`, { headers: auth(T.ceo) });
check('colleague downloads the PDF', dl.status === 200 && Buffer.from(await dl.arrayBuffer()).equals(pdf), dl.status);
const dlx = await fetch(`${API}/files/${pdfUp.id}/download`, { headers: auth(T.gw) });
check('other company cannot download -> 404', dlx.status === 404, dlx.status);

// ============================================================
sectionStart('J. Notifications, my-work, audit log');
const work = async (t) => (await call(t, 'GET', '/quality/my-work')).data;
const wOp = await work(T.op);
check('plain user: no awaitingDecision', Array.isArray(wOp.awaitingDecision) && wOp.awaitingDecision.length === 0);
const wMr = await work(T.mr);
check('QL: awaitingDecision lists only OPEN findings of own company', wMr.awaitingDecision.length > 0 && wMr.awaitingDecision.every((f) => f.reference && !f.reference.startsWith('CAPA')), wMr.awaitingDecision.length);
check('QL awaitingDecision excludes closed and CAPA findings', !wMr.awaitingDecision.some((f) => [nc.id, ncB.id, cc.id].includes(f.id)));
const wQa = await work(T.qa);
check('QA sees planned audits they lead', wQa.audits.some((a) => a.leadAuditorId === U.qa && a.status === 'PLANNED'));
check('QA does not see closed audit', !wQa.audits.some((a) => a.id === audit.id));
const wCeo = await work(T.ceo);
check('CEO owns the reassigned complaint CAPA', wCeo.owned.some((c) => c.id === ccCapa.id));
const selfNotes = await count('Notification', `"userId"=$1 AND subject LIKE 'CAPA assigned%' AND message LIKE $2`, [U.mr, '%']);
check('nobody is notified of their own action (MR opened CAPAs, never got CAPA assigned)', selfNotes === 0, selfNotes);
const crossNotes = Number((await db.query(`SELECT count(*) FROM "Notification" n JOIN "User" u ON u.id = n."userId" WHERE n."tenantId" <> u."tenantId"`)).rows[0].count);
check('no notification crosses companies', crossNotes === 0);
const logged = new Set((await db.query(`SELECT DISTINCT action FROM "AuditLog"`)).rows.map((r) => r.action));
for (const action of ['AUDIT_PLANNED', 'AUDIT_PLAN_UPDATED', 'AUDIT_STARTED', 'AUDIT_REPORT_ISSUED', 'AUDIT_CLOSED', 'AUDIT_CANCELLED', 'FINDING_RAISED', 'FINDING_CLOSED_WITHOUT_CAPA',
  'CAPA_OPENED', 'CAPA_UPDATED', 'CAPA_ACTION_ADDED', 'CAPA_ACTION_COMPLETED', 'CAPA_SUBMITTED_FOR_VERIFICATION', 'CAPA_VERIFIED_EFFECTIVE', 'CAPA_VERIFIED_NOT_EFFECTIVE', 'CAPA_REASSIGNED', 'EVIDENCE_UPLOADED']) {
  check(`audit log has ${action}`, logged.has(action));
}
const auditLog = (await call(T.admin, 'GET', '/audit-logs')).data;
const entries = Array.isArray(auditLog) ? auditLog : auditLog.items ?? [];
check('tenant audit-log API shows CAPA entries to Tenant Admin', entries.some((e) => e.action === 'CAPA_OPENED'));
const gxLog = (await call(T.gx, 'GET', '/audit-logs')).data;
check('globex audit log has no acme CAPA entries', !(Array.isArray(gxLog) ? gxLog : gxLog.items ?? []).some((e) => e.entityId === capa.id));

await db.end();
console.log(`\n==== ${results.pass} passed, ${results.fail} failed ====`);
if (results.fail) { console.log(results.failures.join('\n')); process.exit(1); }
