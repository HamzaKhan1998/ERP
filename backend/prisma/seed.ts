import { config } from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcrypt';
import { PrismaClient } from '../generated/prisma/client.js';
import { PUBLISHED_PASSWORDS } from '../src/auth/password-policy.js';

// Read backend/.env; variables already set in the shell win.
config({ quiet: true });

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL is required to seed the database');
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});


/**
 * The seed creates demo accounts, including a Platform Admin, all sharing one password. It refuses
 * to run on a production database, and the password must be chosen by you (SEED_PASSWORD in
 * backend/.env, at least 12 characters), never a default published in this repository.
 */
function seedPassword(): string {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('The seed creates demo accounts and must not run with NODE_ENV=production.');
  }
  const password = process.env.SEED_PASSWORD ?? '';
  if (password.length < 12) {
    throw new Error('Set SEED_PASSWORD in backend/.env to a password of at least 12 characters before seeding.');
  }
  if (PUBLISHED_PASSWORDS.has(password)) {
    throw new Error('SEED_PASSWORD is a password published in this repository; choose a different one.');
  }
  return password;
}

/**
 * Seeded accounts must choose their own password at first sign-in, because everyone who knows
 * SEED_PASSWORD could otherwise use them. For automated tests on a throwaway database, set
 * SEED_SKIP_PASSWORD_CHANGE=true to leave the seeded password in place.
 */
function seedRequiresPasswordChange(): boolean {
  return process.env.SEED_SKIP_PASSWORD_CHANGE !== 'true';
}

async function main() {
  const password = seedPassword();
  const passwordHash = await bcrypt.hash(password, 12);
  const mustChangePassword = seedRequiresPasswordChange();
  // Re-seeding resets the password and clears any lockout.
  const credentials = { passwordHash, mustChangePassword, passwordChangedAt: null, failedLoginCount: 0, lockedUntil: null };

  const tenant = await prisma.tenant.upsert({
    where: { slug: 'acme-manufacturing' },
    update: { status: 'ACTIVE' },
    create: {
      name: 'Acme Manufacturing',
      slug: 'acme-manufacturing',
      subdomain: 'acme',
      status: 'ACTIVE',
    },
  });

  await prisma.user.upsert({
    where: { email: 'hamzakhannaghar1998@gmail.com' },
    update: { ...credentials, status: 'ACTIVE', isPlatformAdmin: true },
    create: {
      email: 'hamzakhannaghar1998@gmail.com',
      name: 'Hamza Khan',
      ...credentials,
      status: 'ACTIVE',
      isPlatformAdmin: true,
    },
  });

  await prisma.user.upsert({
    where: { email: 'tenant.admin@acme.com' },
    update: { tenantId: tenant.id, ...credentials, status: 'ACTIVE', isTenantAdmin: true },
    create: {
      email: 'tenant.admin@acme.com',
      name: 'Acme Tenant Admin',
      designation: 'Departmental Head',
      ...credentials,
      status: 'ACTIVE',
      isTenantAdmin: true,
      tenantId: tenant.id,
    },
  });

  await prisma.user.upsert({
    where: { email: 'ceo@acme.com' },
    update: { tenantId: tenant.id, ...credentials, status: 'ACTIVE' },
    create: {
      email: 'ceo@acme.com',
      name: 'Acme Managing Director',
      designation: 'CEO / Managing Director',
      ...credentials,
      status: 'ACTIVE',
      tenantId: tenant.id,
    },
  });

  await prisma.user.upsert({
    where: { email: 'management.rep@acme.com' },
    update: { tenantId: tenant.id, ...credentials, status: 'ACTIVE', designation: 'Management Representative' },
    create: {
      email: 'management.rep@acme.com',
      name: 'Acme Management Representative',
      designation: 'Management Representative',
      ...credentials,
      status: 'ACTIVE',
      tenantId: tenant.id,
    },
  });

  // The seeded passwords were just reset, so anyone still signed in to these accounts is signed out.
  await prisma.session.deleteMany({
    where: { user: { email: { in: ['hamzakhannaghar1998@gmail.com', 'tenant.admin@acme.com', 'ceo@acme.com', 'management.rep@acme.com'] } } },
  });

  console.log(
    mustChangePassword
      ? 'Seeded local accounts with the password in SEED_PASSWORD. Each account must choose its own password at first sign-in.'
      : 'Seeded local accounts with the password in SEED_PASSWORD (SEED_SKIP_PASSWORD_CHANGE=true: no password change required).',
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
