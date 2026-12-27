import { INestApplication } from '@nestjs/common';
import { DEFAULT_REFUND_SCHEDULE } from '@hajjly/shared';
import Redis from 'ioredis';
import { PrismaService } from '../src/platform/prisma/prisma.service';
import { Client, createTestApp, FakeOutbox, signInStaff } from './helpers';

const days = (n: number) => new Date(Date.now() + n * 86_400_000);

describe('Portals Security, Governance & Isolation', () => {
  let app: INestApplication;
  let messages: FakeOutbox;
  let redis: Redis;
  let prisma: PrismaService;

  const createdCohortIds: string[] = [];

  beforeAll(async () => {
    ({ app, messages, redis } = await createTestApp());
    prisma = app.get(PrismaService);
  });
  beforeEach(() => redis.flushdb());
  afterAll(async () => {
    if (createdCohortIds.length) {
      await prisma.cohort.updateMany({ where: { id: { in: createdCohortIds } }, data: { status: 'CANCELLED' } });
    }
    await app.close();
  });

  async function makeOperator(name = 'Security Ops') {
    return prisma.operator.create({
      data: {
        name,
        licenceNumber: `LIC-SEC-${Math.random().toString(36).slice(2, 8)}`,
        contactEmail: 'sec-ops@hajjly.test',
        contactPhone: '+2348031110000',
        status: 'ACTIVE',
        paystackSubaccount: 'ACCT_sec_test',
      },
    });
  }

  async function makeCohort(operatorId: string, access: 'OPEN' | 'APPLICATION' = 'APPLICATION') {
    const pkg = await prisma.package.create({
      data: {
        operatorId,
        name: 'Security Test Package',
        inclusions: ['Visa'],
        priceMinor: 4_200_000_00n,
        serviceFeeMinor: 50_000_00n,
        termsMarkdown: 'x'.repeat(60),
        refundSchedule: DEFAULT_REFUND_SCHEDULE as never,
        documentChecklist: [{ type: 'PASSPORT', label: 'Passport', required: true, kind: 'UPLOAD' }] as never,
      },
    });
    const c = await prisma.cohort.create({
      data: {
        packageId: pkg.id,
        slug: `sec-cohort-${Math.random().toString(36).slice(2, 8)}`,
        title: 'Security Test Cohort',
        access,
        departureDate: days(260),
        returnDate: days(270),
        paymentDeadline: days(200),
        capacity: 20,
        minimumSize: 5,
        status: 'OPEN',
      },
    });
    createdCohortIds.push(c.id);
    return c;
  }

  it('enforces four-eyes approval (cannot self-approve, second admin succeeds)', async () => {
    const adminA = await signInStaff(app, messages, { role: 'ADMIN', email: 'admin-a-sec@hajjly.test' });
    const adminB = await signInStaff(app, messages, { role: 'ADMIN', email: 'admin-b-sec@hajjly.test' });

    const created = await adminA.client.post('/staff/admin/approvals', {
      kind: 'TERMS',
      entityType: 'Terms',
      entityId: 'traveller-terms-v4',
      title: 'Publish traveller terms v4',
      summary: 'Updated cancellation clause for 2027 departures.',
      payload: { version: 'v4' },
    });
    expect(created.status).toBe(201);
    const approvalId = created.body.id;

    // Self-approval must be blocked with 403
    const selfRes = await adminA.client.post(`/staff/admin/approvals/${approvalId}/decide`, {
      decision: 'APPROVE',
      checked: true,
    });
    expect(selfRes.status).toBe(403);

    // Second admin approves cleanly
    const peerRes = await adminB.client.post(`/staff/admin/approvals/${approvalId}/decide`, {
      decision: 'APPROVE',
      checked: true,
      note: 'Verified and approved.',
    });
    expect(peerRes.status).toBe(200);
    expect(peerRes.body.status).toBe('APPROVED');
  });

  it('restricts operator business mutations to OWNER sub-role and redacts staff internal notes from operators', async () => {
    const op = await makeOperator('Role Guard Ops');
    const owner = await signInStaff(app, messages, { role: 'OPERATOR', operatorId: op.id, email: 'owner-sec@hajjly.test' });
    const opsUser = await signInStaff(app, messages, { role: 'OPERATOR', operatorId: op.id, email: 'ops-sec@hajjly.test' });
    await prisma.user.update({ where: { id: owner.userId }, data: { operatorRole: 'OWNER' } });
    await prisma.user.update({ where: { id: opsUser.userId }, data: { operatorRole: 'OPERATIONS' } });

    // Non-owner cannot update business or invite an OWNER
    expect((await opsUser.client.patch('/operator/business', { city: 'Abuja' })).status).toBe(403);
    expect((await opsUser.client.post('/operator/team', { email: 'rogue@hajjly.test', operatorRole: 'OWNER' })).status).toBe(403);

    // Owner succeeds
    expect((await owner.client.patch('/operator/business', { city: 'Lagos' })).status).toBe(200);

    // Operator opens a support thread; staff posts an internal note; operator must NOT see it
    const threadRes = await owner.client.post('/operator/messages/threads', {
      subject: 'Settlement question',
      body: 'When does our next payout arrive?',
    });
    expect(threadRes.status).toBe(201);
    const threadId = threadRes.body.id;

    const agent = await signInStaff(app, messages, { role: 'AGENT', email: 'agent-note-sec@hajjly.test' });
    expect((await agent.client.post(`/staff/support/threads/${threadId}/messages`, { body: 'CONFIDENTIAL RISK NOTE', internal: true })).status).toBe(201);
    expect((await agent.client.post(`/staff/support/threads/${threadId}/messages`, { body: 'Public reply to operator', internal: false })).status).toBe(201);

    const viewed = await owner.client.get(`/operator/messages/threads/${threadId}`);
    expect(viewed.status).toBe(200);
    const bodies = (viewed.body.messages as Array<{ body: string }>).map((m) => m.body);
    expect(bodies).toContain('Public reply to operator');
    expect(bodies).not.toContain('CONFIDENTIAL RISK NOTE');
  });

  it('prevents agent horizontal IDOR on escalations and tasks, and allows admin escalation decisions', async () => {
    const agentA = await signInStaff(app, messages, { role: 'AGENT', email: 'agent-a-idor@hajjly.test' });
    const agentB = await signInStaff(app, messages, { role: 'AGENT', email: 'agent-b-idor@hajjly.test' });
    const admin = await signInStaff(app, messages, { role: 'ADMIN', email: 'admin-esc-idor@hajjly.test' });

    const escRes = await agentA.client.post('/staff/escalations', {
      kind: 'EXTRA_TIME',
      reason: 'Traveller requested 3 extra days for bank transfer.',
      urgent: false,
    });
    expect(escRes.status).toBe(201);
    const escId = escRes.body.id;

    // Agent B cannot mutate Agent A's escalation
    expect((await agentB.client.post(`/staff/escalations/${escId}/urgent`, {})).status).toBe(404);

    // Admin can decide the escalation
    const decideRes = await admin.client.post(`/staff/admin/escalations/${escId}/decide`, {
      decision: 'APPROVED',
      note: 'Approved for 3 days.',
    });
    expect(decideRes.status).toBe(200);

    // Staff task assigned to Agent A cannot be completed by Agent B
    const task = await prisma.staffTask.create({
      data: {
        title: 'Call traveller',
        note: 'Verify passport expiry',
        assigneeId: agentA.userId,
        createdById: admin.userId,
      },
    });
    expect((await agentB.client.post(`/staff/tasks/${task.id}/complete`, { outcome: 'REACHED', note: 'Hijacked' })).status).toBe(404);
    expect((await agentA.client.post(`/staff/tasks/${task.id}/complete`, { outcome: 'REACHED', note: 'Called and verified.' })).status).toBe(200);
  });

  it('assisted application creates a paired PENDING_APPROVAL booking so staff can approve it cleanly', async () => {
    const op = await makeOperator('Assisted Ops');
    const cohort = await makeCohort(op.id, 'APPLICATION');
    const agent = await signInStaff(app, messages, { role: 'AGENT', email: 'agent-assist@hajjly.test' });

    const created = await agent.client.post('/staff/applications/assisted', {
      fullName: 'Musa Ibrahim',
      email: 'musa-assisted@hajjly.test',
      cohortId: cohort.id,
      work: 'Civil Engineer',
      why: 'First Umrah with family.',
      language: 'en',
      confirmedWithTraveller: true,
    });
    expect(created.status).toBe(201);
    const appId = created.body.applicationId;

    // Staff decision must succeed (200) instead of 409 CONFLICT
    const approved = await agent.client.post(`/staff/applications/${appId}/decision`, {
      decision: 'APPROVE',
      note: 'Verified over phone.',
    });
    expect(approved.status).toBe(200);
  });

  it('persists Admin CMS content, cohort types, and publishes approved terms versions', async () => {
    const adminA = await signInStaff(app, messages, { role: 'ADMIN', email: 'admin-cms-a@hajjly.test' });
    const adminB = await signInStaff(app, messages, { role: 'ADMIN', email: 'admin-cms-b@hajjly.test' });

    const savedContent = await adminA.client.put('/staff/admin/content', {
      faqs: [{ id: 'faq-1', question: 'Is my money protected?', answer: 'Yes, via Paystack split settlements and receipts.' }],
      guideSteps: [{ id: 'step-1', title: 'Ihram', body: 'Make intention at the Miqat.' }],
    });
    expect(savedContent.status).toBe(200);
    const loadedContent = await adminA.client.get('/staff/admin/content');
    expect(loadedContent.status).toBe(200);
    expect(loadedContent.body.faqs[0].question).toBe('Is my money protected?');

    const savedTypes = await adminA.client.put('/staff/admin/cohort-types', {
      types: [{ key: 'OPEN', name: 'Open Group', applicationRequired: false, summary: 'Open for direct booking.' }],
    });
    expect(savedTypes.status).toBe(200);

    // Two-person approval for TERMS publishes the new version into GET /staff/admin/terms
    const req = await adminA.client.post('/staff/admin/approvals', {
      kind: 'TERMS',
      entityType: 'Terms',
      entityId: 'traveller-terms',
      title: 'Publish traveller terms v5',
      summary: 'Clarified refund cutoff window.',
      payload: { version: 'v5', body: 'Updated v5 legal wording.' },
    });
    expect(req.status).toBe(201);
    expect((await adminB.client.post(`/staff/admin/approvals/${req.body.id}/decide`, { decision: 'APPROVE', checked: true })).status).toBe(200);

    const terms = await adminA.client.get('/staff/admin/terms');
    expect(terms.status).toBe(200);
    const updated = (terms.body as Array<{ id: string; version: string }>).find((t) => t.id === 'traveller-terms');
    expect(updated?.version).toBe('v5');
  });

  it('exposes /health/live and /health/ready endpoints', async () => {
    const anon = new Client(app);
    expect((await anon.get('/health/live')).status).toBe(200);
    expect((await anon.get('/health/ready')).status).toBe(200);
  });
});
