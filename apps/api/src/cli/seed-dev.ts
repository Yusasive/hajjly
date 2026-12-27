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

    // Fill new operator dashboard seed fields on existing SAMPLE data when re-run.
    const fillOperatorSample = async () => {
      const sampleOp = await prisma.operator.findFirst({ where: { name: { startsWith: 'SAMPLE' } }, include: { packages: { include: { cohorts: true } } } });
      if (!sampleOp) return;
      if (!sampleOp.city) {
        await prisma.operator.update({
          where: { id: sampleOp.id },
          data: {
            city: 'Lagos',
            about: 'Licensed Nigerian Umrah and Hajj operator serving small peer cohorts with dedicated guides.',
            bankName: 'SAMPLE Bank',
            bankAccountLast4: '4471',
            agreementAcceptedAt: new Date(),
          },
        });
      }
      const opUser = await prisma.user.findUnique({ where: { email: 'operator@hajjly.local' } });
      if (opUser && !opUser.operatorRole) {
        await prisma.user.update({ where: { id: opUser.id }, data: { operatorRole: 'OWNER' } });
      }
      await prisma.user.upsert({
        where: { email: 'ops@hajjly.local' },
        update: {},
        create: { email: 'ops@hajjly.local', emailVerified: true, role: 'OPERATOR', operatorId: sampleOp.id, operatorRole: 'OPERATIONS', firstName: 'Rahmat', lastName: 'Alabi', onboardedAt: new Date() },
      });
      const firstPkg = sampleOp.packages[0];
      if (firstPkg && !firstPkg.madinahHotel) {
        await prisma.package.update({
          where: { id: firstPkg.id },
          data: { originCity: 'Lagos', airline: 'SAMPLE Air', madinahHotel: 'SAMPLE Hotel Madinah', madinahNights: 4, makkahHotel: 'SAMPLE Hotel Makkah', makkahNights: 6 },
        });
      }
      const firstCohort = firstPkg?.cohorts.find((c) => c.status === 'OPEN');
      if (firstCohort && !(await prisma.cohortRoom.count({ where: { cohortId: firstCohort.id } }))) {
        await prisma.cohortRoom.createMany({
          data: [
            { cohortId: firstCohort.id, name: 'Room 1', kind: 'WOMEN', floor: 'Ground floor', capacity: 4 },
            { cohortId: firstCohort.id, name: 'Room 2', kind: 'MEN', floor: '2nd floor', capacity: 4 },
            { cohortId: firstCohort.id, name: 'Room 3', kind: 'COUPLE', floor: '3rd floor', capacity: 2 },
          ],
        });
      }
      if (firstCohort && opUser && !(await prisma.cohortBroadcast.count({ where: { cohortId: firstCohort.id } }))) {
        await prisma.cohortBroadcast.create({
          data: { cohortId: firstCohort.id, senderId: opUser.id, subject: 'Flight times are confirmed', body: 'Assalamu alaikum everyone, our departure and return flight times are now confirmed in your travel pack.', recipientCount: firstCohort.seatsPaid },
        });
      }
      const agent = await prisma.user.findUnique({ where: { email: 'agent@hajjly.local' } });
      const admin = await prisma.user.findUnique({ where: { email: 'admin@hajjly.local' } });
      if (opUser && agent && !(await prisma.supportThread.count({ where: { operatorId: sampleOp.id } }))) {
        await prisma.supportThread.create({
          data: {
            userId: opUser.id,
            operatorId: sampleOp.id,
            subject: 'Welcome to your Operator workspace',
            status: 'PENDING_TRAVELLER',
            assigneeId: agent.id,
            messages: { create: { senderId: agent.id, body: 'Assalamu alaikum! Let us know here whenever you need to update a licence, bank account, or departure details.' } },
          },
        });
      }
      if (!(await prisma.answerGuideEntry.count())) {
        await prisma.answerGuideEntry.createMany({
          data: [
            { category: 'REFUNDS', question: 'What happens if I cancel more than 60 days before the trip?', answer: 'You get back everything you have paid for your seat, less any non-refundable visa or airline costs the operator has already paid with receipts. The Hajjly service fee is not refundable unless Hajjly or the operator cancels the trip.', checkedBy: 'Sample Admin' },
            { category: 'PAYING', question: 'Can my family help pay for my seat?', answer: 'Yes. Open Payments on your dashboard and create a payment link for one instalment. Anyone with that link can pay safely by card or transfer without seeing your documents or other details.', checkedBy: 'Sample Admin' },
            { category: 'VISAS', question: 'How long does the Umrah visa take?', answer: 'Once Hajjly approves all of your documents, the operator submits your visa application. Most Umrah visas are approved within 5 to 14 days, and we email you as soon as the stage updates.', checkedBy: 'Sample Admin' },
            { category: 'JOINING', question: 'How do application-only cohorts work?', answer: 'You answer two short questions about your work and why you want to join. We reply within 5 working days. Once accepted, you have 48–72 hours to make your first payment and hold your seat.', checkedBy: 'Sample Admin' },
            { category: 'STAYING_SAFE', question: 'Will Hajjly ever ask for a transfer over WhatsApp?', answer: 'No. Never pay into a bank account sent on WhatsApp. Every Hajjly payment happens on your Payments page or an official payment link, with an automatic receipt.', checkedBy: 'Sample Admin' },
          ],
        });
      }
      if (agent && admin && !(await prisma.staffTask.count({ where: { assigneeId: agent.id } }))) {
        await prisma.staffTask.create({
          data: {
            assigneeId: agent.id,
            createdById: admin.id,
            title: 'Check in with travellers missing passport photos',
            note: 'A couple of travellers on the upcoming departure haven’t uploaded a plain-white background photo yet. Give them a quick call or email reminder.',
            dueAt: days(1),
          },
        });
      }
      if (agent && !(await prisma.worryReport.count())) {
        await prisma.worryReport.create({
          data: {
            reporterId: agent.id,
            category: 'ASKING_MONEY',
            about: 'WhatsApp impersonation report',
            details: 'A traveller forwarded a WhatsApp message asking them to transfer their next instalment to an unknown personal account.',
            aboutAdmin: false,
          },
        });
      }
      if (!(await prisma.bankDispute.count())) {
        await prisma.bankDispute.create({
          data: {
            traveller: 'SAMPLE Traveller Dispute',
            amountMinor: 120_000_000n,
            dueAt: days(7),
            note: 'Cardholder queried an instalment payment with their issuing bank.',
          },
        });
      }
      if (agent && !(await prisma.twoPersonApproval.count())) {
        await prisma.twoPersonApproval.create({
          data: {
            kind: 'TERMS',
            entityType: 'Terms',
            entityId: 'refund-terms-v2',
            title: 'Publish updated refund terms (v2)',
            summary: 'Clarifies 60-day operator receipt requirement for new bookings only.',
            payload: { version: 2, scope: 'NEW_BOOKINGS' },
            requestedById: agent.id,
          },
        });
      }
    };

    if (await prisma.operator.findFirst({ where: { name: { startsWith: 'SAMPLE' } } })) {
      await fillTrips();
      await fillOperatorSample();
      console.log('Sample data already present (refreshed operator defaults).');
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
    await fillOperatorSample();
    console.log('Seeded SAMPLE operator, package, rooms, broadcast, message thread, 3 open cohorts and 1 draft.');
    console.log('Staff sign-in (email code via MailHog, then set up an authenticator): admin@hajjly.local, agent@hajjly.local, operator@hajjly.local');
  } finally {
    await prisma.$disconnect();
  }
}

void main();
