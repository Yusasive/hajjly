/**
 * Creates the first Hajjly admin. Every later staff account is invited by an admin.
 *   node dist/cli/create-admin.js --email you@hajjly.com --first Yusuf --last Abdullahi
 * The admin enrols their authenticator app on first sign-in.
 */
import { PrismaClient } from '@prisma/client';
import { parseArgs } from 'node:util';
import { hashPassword } from '../modules/identity';

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      email: { type: 'string' },
      first: { type: 'string' },
      last: { type: 'string' },
      password: { type: 'string' },
      force: { type: 'boolean', default: false },
    },
  });
  const email = values.email?.trim().toLowerCase();
  if (!email || !values.first || !values.last || !values.password || values.password.length < 8) {
    console.error('Usage: create-admin --email <email> --first <first name> --last <last name> --password <min 8 chars> [--force]');
    process.exit(2);
  }

  const passwordHash = await hashPassword(values.password);
  const prisma = new PrismaClient();
  try {
    const admins = await prisma.user.count({ where: { role: 'ADMIN' } });
    if (admins > 0 && !values.force) {
      console.error(`${admins} admin(s) already exist. Ask one to invite you, or pass --force.`);
      process.exit(1);
    }
    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: { email, passwordHash, firstName: values.first!, lastName: values.last!, role: 'ADMIN', emailVerified: true, onboardedAt: new Date() },
      });
      await tx.auditLog.create({ data: { actorRole: 'SYSTEM', action: 'ADMIN_BOOTSTRAPPED', entityType: 'User', entityId: created.id, after: { email } } });
      return created;
    });
    console.log(`Admin created: ${user.email} (${user.id}). Sign in at /auth with email and password, then set up your authenticator app.`);
  } finally {
    await prisma.$disconnect();
  }
}

void main();
