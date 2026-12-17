import { INestApplication } from '@nestjs/common';
import { DEFAULT_REFUND_SCHEDULE } from '@hajjly/shared';
import { PrismaService } from '../src/platform/prisma/prisma.service';
import { Client, createTestApp, FakeOutbox, signInStaff, uniqueEmail } from './helpers';

/**
 * S2 Security verification:
 *  - Live HTTP RBAC enforcement matrix across ANON, TRAVELLER, OPERATOR, AGENT, ADMIN
 *  - Cross-tenant IDOR isolation (Traveller A vs B, Operator A vs B)
 *  - Automatic set-password invite email for admin-created staff accounts
 */
describe('RBAC matrix, IDOR isolation & staff invites (e2e)', () => {
  let app: INestApplication;
  let messages: FakeOutbox;
  let prisma: PrismaService;

  let anon: Client;
  let travellerA: Client;
  let travellerB: Client;
  let operatorA: Client;
  let operatorB: Client;
  let agent: Client;
  let admin: Client;
  let operatorAId: string;
  let operatorBId: string;

  beforeAll(async () => {
    ({ app, messages } = await createTestApp());
    prisma = app.get(PrismaService);

    anon = await new Client(app).init();

    travellerA = await new Client(app).init();
    await travellerA.signIn(messages, uniqueEmail('rbac-trav-a'));

    travellerB = await new Client(app).init();
    await travellerB.signIn(messages, uniqueEmail('rbac-trav-b'));

    const opA = await prisma.operator.create({
      data: {
        name: 'RBAC Operator A',
        licenceNumber: `NAHCON-A-${Date.now()}`,
        licenceExpiresAt: new Date(Date.now() + 365 * 86400_000),
        contactEmail: uniqueEmail('opa'),
        contactPhone: '+2348011110001',
        status: 'VERIFIED',
      },
    });
    const opB = await prisma.operator.create({
      data: {
        name: 'RBAC Operator B',
        licenceNumber: `NAHCON-B-${Date.now()}`,
        licenceExpiresAt: new Date(Date.now() + 365 * 86400_000),
        contactEmail: uniqueEmail('opb'),
        contactPhone: '+2348011110002',
        status: 'VERIFIED',
      },
    });
    operatorAId = opA.id;
    operatorBId = opB.id;

    ({ client: operatorA } = await signInStaff(app, messages, { role: 'OPERATOR', operatorId: operatorAId }));
    ({ client: operatorB } = await signInStaff(app, messages, { role: 'OPERATOR', operatorId: operatorBId }));
    ({ client: agent } = await signInStaff(app, messages, { role: 'AGENT' }));
    ({ client: admin } = await signInStaff(app, messages, { role: 'ADMIN' }));
  });

  afterAll(() => app.close());

  describe('live RBAC matrix across all 5 actor classes', () => {
    const cases: Array<{ path: string; expect: Record<'anon' | 'traveller' | 'operator' | 'agent' | 'admin', number> }> = [
      { path: '/me', expect: { anon: 401, traveller: 200, operator: 200, agent: 200, admin: 200 } },
      { path: '/bookings', expect: { anon: 401, traveller: 200, operator: 403, agent: 403, admin: 403 } },
      { path: '/operator/packages', expect: { anon: 401, traveller: 403, operator: 200, agent: 403, admin: 403 } },
      { path: '/staff/applications', expect: { anon: 401, traveller: 403, operator: 403, agent: 200, admin: 200 } },
      { path: '/staff/operators', expect: { anon: 401, traveller: 403, operator: 403, agent: 200, admin: 200 } },
      { path: '/staff/reconciliation', expect: { anon: 401, traveller: 403, operator: 403, agent: 200, admin: 200 } },
      { path: '/staff/staff-users', expect: { anon: 401, traveller: 403, operator: 403, agent: 403, admin: 200 } },
      { path: '/staff/templates', expect: { anon: 401, traveller: 403, operator: 403, agent: 403, admin: 200 } },
    ];

    for (const row of cases) {
      it(`enforces access on GET ${row.path}`, async () => {
        const actors = {
          anon,
          traveller: travellerA,
          operator: operatorA,
          agent,
          admin,
        };
        for (const [name, client] of Object.entries(actors) as Array<[keyof typeof actors, Client]>) {
          const res = await client.get(row.path);
          expect({ endpoint: row.path, actor: name, status: res.status }).toEqual({
            endpoint: row.path,
            actor: name,
            status: row.expect[name],
          });
        }
      });
    }
  });

  describe('cross-tenant IDOR isolation', () => {
    it('prevents Traveller B from reading or posting to Traveller A support thread', async () => {
      const created = await travellerA.post('/support/threads', {
        subject: 'Private passport question',
        body: 'My passport expires in 7 months.',
      });
      expect(created.status).toBe(201);
      const threadId = created.body.id as string;

      const readByB = await travellerB.get(`/support/threads/${threadId}`);
      expect([403, 404]).toContain(readByB.status);

      const postByB = await travellerB.post(`/support/threads/${threadId}/messages`, {
        body: 'Unauthorized reply',
      });
      expect([403, 404]).toContain(postByB.status);
    });

    it('prevents Operator B from reading or modifying Operator A packages', async () => {
      const created = await operatorA.post('/operator/packages', {
        name: 'Operator A Umrah Classic',
        inclusions: [{ label: 'Return flights Lagos to Jeddah' }, { label: 'Makkah hotel, 7 nights', detail: '5-star' }],
        priceMinor: '450000000',
        termsMarkdown: 'Full package terms. Visa fees are non-refundable once submitted.',
        refundSchedule: DEFAULT_REFUND_SCHEDULE,
      });
      expect(created.status).toBe(201);
      const pkgId = created.body.id as string;

      const readByB = await operatorB.get(`/operator/packages/${pkgId}`);
      expect([403, 404]).toContain(readByB.status);

      const patchByB = await operatorB.patch(`/operator/packages/${pkgId}`, { name: 'Tampered' });
      expect([403, 404]).toContain(patchByB.status);
    });
  });

  describe('automatic staff invite set-password flow', () => {
    it('sends a set-password code on staff invite so the new agent can set a password and reach MFA', async () => {
      const inviteEmail = uniqueEmail('invited-agent');
      const created = await admin.post('/staff/staff-users', {
        email: inviteEmail,
        firstName: 'Amina',
        lastName: 'Bello',
        role: 'AGENT',
      });
      expect(created.status).toBe(201);

      const setupCode = messages.lastCodeFor(inviteEmail);
      expect(setupCode).toMatch(/^\d{6}$/);

      const invitedClient = await new Client(app).init();
      const reset = await invitedClient.post('/auth/password/reset', {
        email: inviteEmail,
        code: setupCode,
        newPassword: 'InvitedAgent123!',
      });
      expect(reset.status).toBe(204);

      const login = await invitedClient.post('/auth/login', {
        email: inviteEmail,
        password: 'InvitedAgent123!',
      });
      expect(login.status).toBe(200);
      expect(login.body.kind).toBe('MFA_REQUIRED');
    });
  });
});
