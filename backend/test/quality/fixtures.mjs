// Extra test accounts on top of the seed: a second company, a plain employee, a suspended user, documents.
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
const require = createRequire(new URL('../../package.json', import.meta.url));
if (process.env.QUALITY_TEST_DB !== '1') {
  console.error('Refusing to run: this adds test companies and accounts. Point backend/.env at a throwaway database and set QUALITY_TEST_DB=1.');
  process.exit(1);
}
const pg = require('pg');
const bcrypt = require('bcrypt');
const fs = require('node:fs');
const url = fs.readFileSync(new URL('../../.env', import.meta.url), 'utf8').match(/^DATABASE_URL=(.*)$/m)[1].replace(/"/g, '');
const client = new pg.Client({ connectionString: url });
await client.connect();
if (!process.env.SEED_PASSWORD) throw new Error('Set SEED_PASSWORD (the same value used to seed the database)');
const hash = await bcrypt.hash(process.env.SEED_PASSWORD, 4);
const acme = (await client.query(`SELECT id FROM "Tenant" WHERE subdomain='acme'`)).rows[0].id;
const globex = randomUUID();
await client.query(`INSERT INTO "Tenant"(id,name,slug,subdomain,status,"updatedAt") VALUES($1,'Globex','globex','globex','ACTIVE',now())`, [globex]);
const user = async (tenantId, email, name, designation, extra = {}) => {
  const id = randomUUID();
  await client.query(`INSERT INTO "User"(id,"tenantId",email,name,"passwordHash",designation,"isTenantAdmin",status,"updatedAt") VALUES($1,$2,$3,$4,$5,$6,$7,$8,now())`,
    [id, tenantId, email, name, hash, designation, extra.admin ?? false, extra.status ?? 'ACTIVE']);
  return id;
};
await user(globex, 'admin@globex.com', 'Globex Admin', 'Management Representative', { admin: true });
await user(globex, 'worker@globex.com', 'Globex Worker', 'Operator');
await user(acme, 'qa.engineer@acme.com', 'Acme QA Engineer', 'Quality Engineer');
await user(acme, 'operator@acme.com', 'Acme Operator', 'Operator');
await user(acme, 'viewer@acme.com', 'Acme Viewer', 'Sales');
await user(acme, 'suspended@acme.com', 'Acme Suspended', 'Operator', { status: 'SUSPENDED' });
await user(acme, 'invited@acme.com', 'Acme Invited', 'Operator', { status: 'INVITED' });
for (const [tenantId, number] of [[acme, 'QSP-ST-004'], [globex, 'GLX-QP-001']]) {
  await client.query(`INSERT INTO "Document"(id,"tenantId",title,"controlNumber",level,status,"updatedAt") VALUES($1,$2,$3,$4,'LEVEL_2','DRAFT',now())`,
    [randomUUID(), tenantId, `Receiving inspection (${number})`, number]);
}
await client.end();
console.log('fixtures added');
