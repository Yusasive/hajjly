/**
 * Local development data only. Refuses to run in staging or production.
 * Everything is labelled SAMPLE: the pilot operator and cohort details are not
 * confirmed yet (PRD open questions 2, 4 and 7).
 *   node dist/cli/seed-dev.js
 */
import { Prisma, PrismaClient } from '@prisma/client';
import { sampleTripInfo } from './sample-trip';
import { DEFAULT_REFUND_SCHEDULE, STANDARD_UMRAH_CHECKLIST, tripInfoSchema } from '@hajjly/shared';

const env = process.env.NODE_ENV ?? 'development';
if (env === 'staging' || env === 'production') {
  console.error('seed-dev refuses to run outside development.');
  process.exit(1);
}

const days = (n: number) => new Date(Date.now() + n * 86_400_000);
const dateOnly = (d: Date) => new Date(`${d.toISOString().slice(0, 10)}T00:00:00Z`);

async function main(): Promise<void> {
  const prisma = new PrismaClient();
  try {
    // The three batches in the design. Run again after an upgrade: existing data is left alone.
    if (!(await prisma.batch.count())) {
      const batch = (name: string, month: string, last: string) => ({ name, month, finalPaymentAt: new Date(`${last}T23:59:00+01:00`) });
      await prisma.batch.createMany({ data: [batch('Batch 1', '2027-08', '2027-06-14'), batch('Batch 2', '2027-10', '2027-08-09'), batch('Batch 3', '2027-12', '2027-10-11')] });
      console.log('Seeded 3 batches.');
    }

    // Trip details for SAMPLE cohorts that have none. Real cohorts are left for an admin to fill in.
    const fillTrips = async () => {
      const bare = await prisma.cohort.findMany({ where: { tripInfo: { equals: Prisma.DbNull }, package: { operator: { name: { startsWith: 'SAMPLE' } } } } });
      for (const c of bare) await prisma.cohort.update({ where: { id: c.id }, data: { tripInfo: tripInfoSchema.parse(sampleTripInfo(Math.round((c.returnDate.getTime() - c.departureDate.getTime()) / 86_400_000))) } });
      if (bare.length) console.log(`Seeded trip details for ${bare.length} cohorts.`);
    };

    if (await prisma.operator.findFirst({ where: { name: { startsWith: 'SAMPLE' } } })) {
      await fillTrips();
      console.log('Sample data already present.');
      return;
    }

    const operator = await prisma.operator.create({
      data: { name: 'SAMPLE Travels Ltd', licenceNumber: 'SAMPLE-LIC-0001', licenceExpiresAt: days(720), contactEmail: 'ops@sample-travels.example', contactPhone: '+2348000000000', paystackSubaccount: 'ACCT_sample', status: 'ACTIVE' },
    });

    await prisma.user.upsert({ where: { email: 'admin@hajjly.local' }, update: {}, create: { email: 'admin@hajjly.local', emailVerified: true, role: 'ADMIN', firstName: 'Sample', lastName: 'Admin', onboardedAt: new Date() } });
    await prisma.user.upsert({ where: { email: 'agent@hajjly.local' }, update: {}, create: { email: 'agent@hajjly.local', emailVerified: true, role: 'AGENT', firstName: 'Sample', lastName: 'Agent', onboardedAt: new Date() } });
    await prisma.user.upsert({ where: { email: 'operator@hajjly.local' }, update: {}, create: { email: 'operator@hajjly.local', emailVerified: true, role: 'OPERATOR', operatorId: operator.id, firstName: 'Sample', lastName: 'Operator', onboardedAt: new Date() } });

    const terms = [
      '## What you are booking',
      'A seat in a SAMPLE Umrah cohort operated by SAMPLE Travels Ltd. This is development data, not a real offer.',
      '## Visa',
      'Visa fees paid to the Saudi authorities are not refundable once the application is submitted.',
      '## Changes',
      'Hotels may change to one of equal or higher standard, with at least 14 days notice.',
    ].join('\n\n');

    const standard = await prisma.package.create({
      data: {
        operatorId: operator.id,
        name: 'SAMPLE Standard Umrah, 10 nights',
        inclusions: [
          { label: 'Return flights', detail: 'Lagos to Jeddah, economy, 2 x 23 kg bags' },
          { label: 'Makkah hotel, 6 nights', detail: '4-star, about 500 m from the Haram, shared room of 4' },
          { label: 'Madinah hotel, 4 nights', detail: '4-star, about 300 m from Masjid an-Nabawi' },
          { label: 'Ground transport', detail: 'Airport transfers and Makkah to Madinah by coach' },
          { label: 'Umrah visa processing', detail: '' },
          { label: 'Group guide and pre-departure briefing', detail: '' },
        ],
        priceMinor: 4_200_000_00n,
        serviceFeeMinor: 50_000_00n,
        termsMarkdown: terms,
        refundSchedule: DEFAULT_REFUND_SCHEDULE as never,
        documentChecklist: STANDARD_UMRAH_CHECKLIST as never,
      },
    });

    const cohorts = [
      { title: 'SAMPLE Tech Umrah', communityTag: 'TECH', offset: 75, access: 'OPEN' as const },
      { title: 'SAMPLE Doctors Umrah', communityTag: 'DOCTORS', offset: 105, access: 'APPLICATION' as const },
      { title: 'SAMPLE Open Umrah', communityTag: null, offset: 140, access: 'OPEN' as const },
    ];
    for (const [i, c] of cohorts.entries()) {
      await prisma.cohort.create({
        data: {
          packageId: standard.id,
          title: c.title,
          slug: `sample-${c.title.toLowerCase().replace(/[^a-z]+/g, '-')}-${i}`,
          communityTag: c.communityTag,
          access: c.access,
          departureDate: dateOnly(days(c.offset)),
          returnDate: dateOnly(days(c.offset + 10)),
          capacity: 30,
          minimumSize: 15,
          applicationDeadline: c.access === 'APPLICATION' ? days(c.offset - 50) : null,
          paymentDeadline: days(c.offset - 40),
          status: 'OPEN',
        },
      });
    }
    await prisma.cohort.create({
      data: { packageId: standard.id, title: 'SAMPLE Students Umrah (draft)', slug: 'sample-students-draft', communityTag: 'STUDENTS', departureDate: dateOnly(days(180)), returnDate: dateOnly(days(190)), capacity: 20, minimumSize: 10, paymentDeadline: days(140) },
    });

    await fillTrips();
    console.log('Seeded SAMPLE operator, package, 3 open cohorts and 1 draft.');
    console.log('Staff sign-in (email code via MailHog, then set up an authenticator): admin@hajjly.local, agent@hajjly.local, operator@hajjly.local');
  } finally {
    await prisma.$disconnect();
  }
}

void main();
