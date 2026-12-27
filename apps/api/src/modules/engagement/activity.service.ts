import { Injectable } from '@nestjs/common';
import type { AuditLog } from '@prisma/client';
import { formatMoney, STAGE_LABELS, type ActivityKind, type ActivityPage, type ChecklistItem, type OperatorActivityKind, type OperatorActivityPage, type Stage } from '@hajjly/shared';
import { PrismaService } from '../../platform/prisma/prisma.service';

const PAGE = 30;

type Data = Record<string, unknown>;
interface Names {
  document(id: string): string;
}
type Line = { kind: ActivityKind; text: (row: AuditLog, after: Data, names: Names) => string | null };

const SIGN_IN = { EMAIL_CODE: 'with an email code', GOOGLE: 'with Google', TWO_STEP: 'with two-step sign-in' } as const;
const money = (v: unknown) => (typeof v === 'string' ? formatMoney({ amountMinor: v, currency: 'NGN' }) : '');
const line = (kind: ActivityKind, text: string | Line['text']): Line => ({ kind, text: typeof text === 'string' ? () => text : text });
const doc = (what: string) => line('DOCUMENT', (r, _a, n) => `${n.document(r.entityId)} ${what}`);

/** The audit entries a traveller sees, in their words. Anything not listed here stays internal. */
const LINES: Record<string, Line> = {
  SIGNED_IN: line('SIGN_IN', (_r, a) => `Signed in ${SIGN_IN[a.method as keyof typeof SIGN_IN] ?? ''}`.trim()),
  SESSION_LOGOUT: line('SIGN_IN', 'Signed out'),
  SESSION_REVOKED_BY_USER: line('SIGN_IN', 'Signed out another device'),
  SESSION_REUSE_DETECTED: line('SIGN_IN', 'Signed out a device to protect your account'),
  TWO_STEP_ON: line('SIGN_IN', 'Two-step sign-in turned on'),
  TWO_STEP_OFF: line('SIGN_IN', 'Two-step sign-in turned off'),
  TWO_STEP_CODES_RENEWED: line('SIGN_IN', 'New recovery codes made'),
  TWO_STEP_RECOVERY_USED: line('SIGN_IN', 'Recovery code used'),
  EMAIL_CHANGED: line('SIGN_IN', 'Email address changed'),
  MFA_RESET: line('SIGN_IN', 'Two-step sign-in reset'),
  PAYMENT_SUCCESS: line('PAYMENT', (_r, a) => `Payment received, ${money(a.amountMinor)}`),
  OFFLINE_PAYMENT_RECORDED: line('PAYMENT', (_r, a) => `Bank transfer recorded, ${money(a.amountMinor)}`),
  PAYMENT_DATE_MOVED: line('PAYMENT', 'Payment date moved, because payments were paused'),
  PLAN_CHOSEN: line('PAYMENT', (_r, a) => (a.payments === 1 ? 'One payment chosen' : `Plan of ${a.payments} payments set`)),
  MORE_TIME_REQUESTED: line('PAYMENT', 'More time to pay requested'),
  MORE_TIME_APPROVED: line('PAYMENT', 'More time to pay given'),
  MORE_TIME_DECLINED: line('PAYMENT', 'More time to pay turned down'),
  REFUND_REQUESTED: line('PAYMENT', (_r, a) => `Refund of ${money(a.amountMinor)} requested`),
  REFUND_COMPLETED: line('PAYMENT', 'Refund sent'),
  DOCUMENT_RECEIVED: doc('added'),
  DOCUMENT_VIEWED: doc('opened'),
  DOCUMENT_APPROVED: doc('approved'),
  DOCUMENT_NEEDS_FIXING: doc('sent back for fixing'),
  DOCUMENTS_MOVED: line('DOCUMENT', 'Your documents moved to your new trip'),
  MANIFEST_DOWNLOADED: line('DOCUMENT', 'Traveller list downloaded'),
  APPLICATION_SUBMITTED: line('BOOKING', 'Application sent'),
  APPLICATION_APPROVED: line('BOOKING', 'Application accepted'),
  APPLICATION_DECLINED: line('BOOKING', 'Application declined'),
  APPLICATION_WAITLISTED: line('BOOKING', 'Added to the waiting list'),
  WAITING_LIST_JOINED: line('BOOKING', 'Joined the waiting list'),
  URGENT_HELP_ASKED: line('BOOKING', 'Asked for help during the trip'),
  URGENT_HELP_TAKEN: line('BOOKING', 'Someone took your request for help'),
  URGENT_HELP_CLOSED: line('BOOKING', 'Request for help closed'),
  COMPLAINT_MADE: line('BOOKING', (_r, a) => `Complaint ${typeof a.number === 'string' ? a.number : ''} made`),
  COMPLAINT_REVIEW_ASKED: line('BOOKING', 'Asked an admin to look at a complaint again'),
  COMPLAINT_ANSWERED: line('BOOKING', 'Complaint answered'),
  REVIEW_SHARED: line('BOOKING', 'Agreed to your review being on the website'),
  REVIEW_TAKEN_BACK: line('BOOKING', 'Took your review off the website'),
  CONSENT_GRANTED: line('BOOKING', (_r, a) => (a.type === 'MARKETING' ? 'Asked for emails about new trips' : 'Agreed to a notice')),
  CONSENT_WITHDRAWN: line('BOOKING', (_r, a) => (a.type === 'MARKETING' ? 'Stopped emails about new trips' : 'Took back a yes')),
  ACCOUNT_CLOSE_ASKED: line('BOOKING', 'Asked to close your account'),
  ACCOUNT_CLOSE_UNDONE: line('BOOKING', 'Kept your account open'),
  BOOKING_HELD: line('BOOKING', 'Seat held'),
  TERMS_ACCEPTED: line('BOOKING', 'Price and terms accepted'),
  BOOKING_PAID: line('BOOKING', 'Seat confirmed'),
  BOOKING_EXPIRED: line('BOOKING', 'Seat released'),
  BOOKING_CANCELLED: line('BOOKING', 'Booking cancelled'),
  BOOKING_MOVED: line('BOOKING', 'Seat moved to another batch'),
  BOOKING_MOVE_CONFIRMED: line('BOOKING', 'New trip confirmed'),
  FAMILY_ADDED: line('BOOKING', (_r, a) => `Seat asked for: ${typeof a.name === 'string' ? a.name : 'family'}`),
  FAMILY_SEAT_CLAIMED: line('BOOKING', 'Took over a seat added by family'),
  PAYMENT_LINK_CREATED: line('PAYMENT', 'Payment link made'),
  PAYMENT_LINK_TURNED_OFF: line('PAYMENT', 'Payment link turned off'),
  NEEDS_SAVED: line('BOOKING', 'Support and room choices saved'),
  NEEDS_VIEWED: line('BOOKING', 'Support and room choices opened'),
  NEEDS_ANSWERED: line('BOOKING', 'Reply about your support and room'),
  NEEDS_TAKEN_BACK: line('BOOKING', 'Support and room choices taken back'),
  GROUP_NUMBER_SHARED: line('BOOKING', 'Agreed to join a WhatsApp group'),
  GROUP_NUMBER_WITHDRAWN: line('BOOKING', 'Changed your mind about the WhatsApp group'),
  PASSPORT_DETAILS_RECORDED: line('DOCUMENT', 'Passport details read from your passport'),
  USER_PROFILE_UPDATED: line('BOOKING', 'Profile updated'),
  DATA_EXPORTED: line('BOOKING', 'Copy of your data downloaded'),
  ...Object.fromEntries(Object.entries(STAGE_LABELS).map(([stage, label]) => [`STAGE_${stage as Stage}`, line('BOOKING', label)])),
};

/** "Chrome on Windows", from a user agent. */
function device(ua: string | null): string {
  if (!ua) return '';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\/|CriOS\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  const system = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  return browser && system ? `${browser} on ${system}` : browser || system;
}

/** The traveller's own slice of the audit log, which nobody can edit or delete. */
@Injectable()
export class ActivityService {
  constructor(private readonly prisma: PrismaService) {}

  async forTraveller(userId: string, filter: { kind?: ActivityKind; before?: string }): Promise<ActivityPage> {
    const bookings = await this.prisma.booking.findMany({
      where: { userId },
      select: { id: true, applicationId: true, payments: { select: { id: true } }, refunds: { select: { id: true } }, documents: { select: { id: true, type: true } }, cohort: { select: { package: { select: { documentChecklist: true } } } } },
    });
    const complaints = await this.prisma.complaint.findMany({ where: { userId }, select: { id: true } });
    const ids = (f: (b: (typeof bookings)[number]) => (string | null)[]) => bookings.flatMap(f).filter((x): x is string => !!x);
    const of = (entityType: string, entityId: string[]) => ({ entityType, entityId: { in: entityId } });
    const actions = Object.keys(LINES).filter((a) => !filter.kind || LINES[a]!.kind === filter.kind);

    const rows = await this.prisma.auditLog.findMany({
      where: {
        action: { in: actions },
        ...(filter.before ? { id: { lt: BigInt(filter.before) } } : {}),
        OR: [
          { entityType: { in: ['Session', 'User'] }, actorId: userId },
          { entityType: 'Consent', actorId: userId },
          of('Complaint', complaints.map((c) => c.id)),
          of('User', [userId]),
          of('Booking', ids((b) => [b.id])),
          of('Application', ids((b) => [b.applicationId])),
          of('Payment', ids((b) => b.payments.map((p) => p.id))),
          of('Refund', ids((b) => b.refunds.map((r) => r.id))),
          of('Document', ids((b) => b.documents.map((d) => d.id))),
        ],
      },
      orderBy: { id: 'desc' },
      take: PAGE + 1,
    });

    const labels = new Map(
      bookings.flatMap((b) => {
        const items = b.cohort.package.documentChecklist as unknown as ChecklistItem[];
        return b.documents.map((d) => [d.id, items.find((i) => i.type === d.type)?.label ?? 'Document'] as const);
      }),
    );
    const names: Names = { document: (id) => labels.get(id) ?? 'Document' };
    const shown = rows.slice(0, PAGE);
    return {
      entries: shown.map((r) => {
        const { kind, text } = LINES[r.action]!;
        const mine = r.actorId === userId;
        const what = text(r, (r.after ?? {}) as Data, names) ?? '';
        const where = r.action === 'SIGNED_IN' ? device(r.userAgent) : '';
        return { id: r.id.toString(), kind, text: where ? `${what}, ${where}` : what, by: mine ? 'You' : r.actorRole === 'OPERATOR' ? 'Your operator' : 'Hajjly', at: r.createdAt.toISOString() };
      }),
      next: rows.length > PAGE ? shown.at(-1)!.id.toString() : null,
    };
  }

  /** Artboard 15: immutable operator-scoped audit log. */
  async forOperator(operatorId: string, filter: { kind?: OperatorActivityKind; before?: string }): Promise<OperatorActivityPage> {
    const [team, cohorts, packages] = await Promise.all([
      this.prisma.user.findMany({ where: { operatorId }, select: { id: true, firstName: true, lastName: true, email: true } }),
      this.prisma.cohort.findMany({ where: { package: { operatorId } }, select: { id: true } }),
      this.prisma.package.findMany({ where: { operatorId }, select: { id: true } }),
    ]);
    const teamIds = team.map((u) => u.id);
    const cohortIds = cohorts.map((c) => c.id);
    const packageIds = packages.map((p) => p.id);
    const teamName = new Map(team.map((u) => [u.id, [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email || 'Team member']));

    const OP_MAP: Record<string, { kind: OperatorActivityKind; label: (r: AuditLog) => string }> = {
      SIGNED_IN: { kind: 'SIGN_INS', label: (r) => `Signed in${device(r.userAgent) ? `, ${device(r.userAgent)}` : ''}` },
      SESSION_LOGOUT: { kind: 'SIGN_INS', label: () => 'Signed out' },
      TWO_STEP_ON: { kind: 'SIGN_INS', label: () => 'Two-step sign-in turned on' },
      TWO_STEP_CODES_RENEWED: { kind: 'SIGN_INS', label: () => 'New recovery codes generated' },
      DOCUMENT_VIEWED: { kind: 'PAPERS', label: () => 'Opened a traveller document' },
      MANIFEST_DOWNLOADED: { kind: 'PAPERS', label: () => 'Downloaded cohort manifest (CSV)' },
      NEEDS_VIEWED: { kind: 'PAPERS', label: () => 'Opened traveller support needs' },
      STAGE_VISA_PROCESSING: { kind: 'VISAS', label: () => 'Marked visa as processing' },
      STAGE_VISA_APPROVED: { kind: 'VISAS', label: () => 'Marked visa as approved' },
      STAGE_READY_TO_TRAVEL: { kind: 'VISAS', label: () => 'Marked traveller ready to travel' },
      STAGE_VISA_REFUSED: { kind: 'VISAS', label: () => 'Recorded visa refusal' },
      COHORT_PROPOSED: { kind: 'TRIPS', label: () => 'Proposed a new departure' },
      PACKAGE_CREATED: { kind: 'TRIPS', label: () => 'Created a package' },
      PACKAGE_UPDATED: { kind: 'TRIPS', label: () => 'Updated a package' },
      COHORT_BROADCAST_SENT: { kind: 'TRIPS', label: () => 'Sent a group message' },
      COHORT_ROOM_CREATED: { kind: 'TRIPS', label: () => 'Added a hotel room' },
      ROOM_ASSIGNED: { kind: 'TRIPS', label: () => 'Updated room assignment' },
      NEEDS_ANSWERED: { kind: 'TRIPS', label: () => 'Updated support need arrangement' },
      OPERATOR_UPDATED: { kind: 'TRIPS', label: () => 'Updated business details' },
      OPERATOR_TEAM_INVITED: { kind: 'SIGN_INS', label: () => 'Invited a team member' },
      OPERATOR_TEAM_REMOVED: { kind: 'SIGN_INS', label: () => 'Removed a team member' },
      OPERATOR_AGREEMENT_ACCEPTED: { kind: 'TRIPS', label: () => 'Accepted operator agreement' },
    };

    const actions = Object.keys(OP_MAP).filter((a) => !filter.kind || OP_MAP[a]!.kind === filter.kind);

    const rows = await this.prisma.auditLog.findMany({
      where: {
        action: { in: actions },
        ...(filter.before ? { id: { lt: BigInt(filter.before) } } : {}),
        OR: [
          { actorId: { in: teamIds } },
          { entityType: 'Operator', entityId: operatorId },
          ...(cohortIds.length ? [{ entityType: 'Cohort', entityId: { in: cohortIds } }] : []),
          ...(packageIds.length ? [{ entityType: 'Package', entityId: { in: packageIds } }] : []),
        ],
      },
      orderBy: { id: 'desc' },
      take: PAGE + 1,
    });

    const shown = rows.slice(0, PAGE);
    return {
      entries: shown.map((r) => ({
        id: r.id.toString(),
        kind: OP_MAP[r.action]!.kind,
        when: r.createdAt.toISOString(),
        who: r.actorId ? (teamName.get(r.actorId) ?? (r.actorRole === 'OPERATOR' ? 'Operator' : 'Hajjly')) : 'System',
        what: OP_MAP[r.action]!.label(r),
      })),
      next: rows.length > PAGE ? shown.at(-1)!.id.toString() : null,
    };
  }
}
