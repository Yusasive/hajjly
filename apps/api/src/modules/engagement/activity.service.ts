import { Injectable } from '@nestjs/common';
import type { AuditLog } from '@prisma/client';
import { formatMoney, STAGE_LABELS, type ActivityKind, type ActivityPage, type ChecklistItem, type Stage } from '@hajjly/shared';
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
  MFA_RESET: line('SIGN_IN', 'Two-step sign-in reset'),
  PAYMENT_SUCCESS: line('PAYMENT', (_r, a) => `Payment received, ${money(a.amountMinor)}`),
  OFFLINE_PAYMENT_RECORDED: line('PAYMENT', (_r, a) => `Bank transfer recorded, ${money(a.amountMinor)}`),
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
    const ids = (f: (b: (typeof bookings)[number]) => (string | null)[]) => bookings.flatMap(f).filter((x): x is string => !!x);
    const of = (entityType: string, entityId: string[]) => ({ entityType, entityId: { in: entityId } });
    const actions = Object.keys(LINES).filter((a) => !filter.kind || LINES[a]!.kind === filter.kind);

    const rows = await this.prisma.auditLog.findMany({
      where: {
        action: { in: actions },
        ...(filter.before ? { id: { lt: BigInt(filter.before) } } : {}),
        OR: [
          { entityType: { in: ['Session', 'User'] }, actorId: userId },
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
}
