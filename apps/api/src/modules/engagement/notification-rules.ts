import { Inject, Injectable } from '@nestjs/common';
import { STAGE_LABELS, travellerStageAction, type ChecklistItem, type Stage } from '@hajjly/shared';
import { APP_CONFIG, AppConfig } from '../../platform/config/config';
import type { PublishedEvent } from '../../platform/outbox/outbox.service';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { BookingsService, paidTowards, PlansService, type BookingFileContext } from '../booking';
import { UsersService } from '../identity';
import { complaintNumber, visibleTo } from './complaints.service';

/** One message to plan: who, which template, and its variables (path is the in-app link). */
export interface PlannedNotice {
  userId: string;
  templateKey: string;
  vars: Record<string, string>;
}

const lagos = (d: Date | string, withTime = true) =>
  new Date(d).toLocaleString('en-GB', { timeZone: 'Africa/Lagos', weekday: 'short', day: 'numeric', month: 'short', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : { year: 'numeric' }) });
/** 15 April 2027, in Lagos. */
const longDay = (d: Date, withYear = true) => d.toLocaleString('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'long', ...(withYear ? { year: 'numeric' } : {}) });
/** ₦4,250,000 (kobo only when there are some): short enough for SMS. */
const naira = (minor: bigint | string | number) => `₦${(Number(minor) / 100).toLocaleString('en-NG', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
/** 14 to 25 August 2027. Cohort dates are calendar dates, stored as midnight UTC. */
function travelDates(from: Date, to: Date): string {
  const [a, b] = [from, to].map((d) => ({ day: d.getUTCDate(), month: d.toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' }), year: d.getUTCFullYear() }));
  const start = a!.year !== b!.year ? `${a!.day} ${a!.month} ${a!.year}` : a!.month !== b!.month ? `${a!.day} ${a!.month}` : a!.day;
  return `${start} to ${b!.day} ${b!.month} ${b!.year}`;
}
const seatVars = (b: BookingFileContext) => ({
  amount: naira(b.totalMinor),
  holdExpiresAt: b.holdExpiresAt ? lagos(b.holdExpiresAt) : '',
  travelDates: travelDates(b.cohort.departureDate, b.cohort.returnDate),
  operatorName: b.cohort.package.operator.name,
  packagePrice: naira(b.packagePriceMinor),
  serviceFee: naira(b.serviceFeeMinor),
});
const PHOTO_TIP = 'For a clear photo: lay the document flat in daylight, keep all four corners in view, and check the text is sharp before you upload.';
const fullName = (u: { firstName: string | null; lastName: string | null }) => [u.firstName, u.lastName].filter(Boolean).join(' ') || 'A traveller';

/**
 * PRD 9 P0 triggers, as a map from outbox event to notices. Each rule reads
 * current data, so a notice describes the booking as it is when it is sent.
 * The account verification code is not here: it is sent directly by the OTP
 * service because it cannot wait for the outbox.
 */
@Injectable()
export class NotificationRules {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingsService,
    private readonly plans: PlansService,
    private readonly users: UsersService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Event types that can produce notices; the worker subscribes to exactly these. */
  static readonly EVENTS = [
    'booking.held',
    'application.submitted',
    'application.approved',
    'application.declined',
    'application.waitlisted',
    'booking.hold_reminder',
    'payment.succeeded',
    'booking.paid',
    'booking.expired',
    'booking.cancelled',
    'document.received',
    'document.approved',
    'document.needs_fixing',
    'booking.stage_changed',
    'cohort.confirmed',
    'refund.completed',
    'refund.failed',
    'refund.requested',
    'support.staff_replied',
    'instalment.due_soon',
    'booking.moved',
    'booking.choose_trip',
    'booking.cohort_choice',
    'needs.saved',
    'needs.replied',
    'visa.retry',
    'time_request.created',
    'time_request.approved',
    'time_request.declined',
    'waitlist.joined',
    'waitlist.seat_offered',
    'payments.resumed',
    'complaint.made',
    'complaint.review_asked',
    'complaint.answered',
    'urgent.asked',
    'urgent.taken',
    'account.close_asked',
    'cohort.broadcast_sent',
    'traveller.chased',
    'support.opened',
    'escalation.created',
    'worry.reported',
    'worry.updated',
    'approval.approved',
    'approval.returned',
    'dispute.responded',
  ] as const;

  async plan(e: PublishedEvent): Promise<PlannedNotice[]> {
    const p = e.payload as Record<string, unknown>;
    const str = (k: string) => (typeof p[k] === 'string' ? (p[k] as string) : undefined);

    switch (e.eventType) {
      case 'booking.held': {
        if (str('from') === 'PENDING_APPROVAL') return []; // the approval notice covers it
        const b = await this.booking(str('bookingId'));
        if (!b || b.status !== 'HELD') return [];
        return [this.toTraveller(b, 'SEAT_HELD', seatVars(b))];
      }
      case 'application.submitted': {
        const b = await this.booking(str('bookingId'));
        return b ? [this.toTraveller(b, 'APPLICATION_RECEIVED', {})] : [];
      }
      case 'application.approved':
      case 'application.declined':
      case 'application.waitlisted': {
        const b = await this.bookings.fileContextByApplication(e.aggregateId);
        if (!b) return [];
        const app = await this.prisma.application.findUnique({ where: { id: e.aggregateId }, select: { reviewNote: true } });
        if (e.eventType === 'application.declined' && app?.reviewNote === 'The cohort was cancelled.') return []; // COHORT_CANCELLED covers it
        const key = { 'application.approved': 'APPLICATION_APPROVED', 'application.declined': 'APPLICATION_DECLINED', 'application.waitlisted': 'APPLICATION_WAITLISTED' }[e.eventType];
        return [this.toTraveller(b, key, { ...seatVars(b), reason: app?.reviewNote ?? 'No reason was given.' })];
      }
      case 'booking.hold_reminder': {
        const b = await this.booking(str('bookingId'));
        if (!b || b.status !== 'HELD') return [];
        return [this.toTraveller(b, 'PAYMENT_DUE_SOON', { ...seatVars(b), hoursLeft: String(p.hoursLeft ?? '') })];
      }
      case 'payment.succeeded': {
        const b = await this.booking(str('bookingId'));
        if (!b || b.status !== 'PAID') return []; // money we could not keep is handled by the refund flow
        const amount = naira(String(p.amountMinor ?? b.totalMinor));
        const paid = await this.prisma.payment.findUnique({ where: { id: e.aggregateId }, select: { payerName: true } });
        if (paid?.payerName) return [this.toTraveller(b, 'LINK_PAID', { payerName: paid.payerName, amount }, `/bookings/${b.id}/pay`)];
        const parts = await this.plans.of(this.prisma, b.id);
        const first = b.carriedMinor === 0n && new Set(parts.filter((i) => i.paidAt).map((i) => i.paymentId)).size <= 1;
        if (first) return [this.toTraveller(b, 'PAYMENT_RECEIVED', { amount }, `/bookings/${b.id}/documents`)];
        const next = parts.find((i) => !i.paidAt);
        return [this.toTraveller(b, 'INSTALMENT_RECEIVED', { amount, nextStep: next ? `Your next payment is on ${longDay(next.dueAt)}.` : 'Your seat is fully paid.' }, `/bookings/${b.id}/pay`)];
      }
      case 'booking.paid': {
        const b = await this.booking(str('bookingId'));
        if (!b) return [];
        return this.toOperator(b, 'OPERATOR_NEW_BOOKING', { travellerName: fullName(b.user), amount: naira(await this.paidSoFar(b)) }, `/operator/bookings/${b.id}`);
      }
      case 'booking.expired': {
        const b = await this.booking(str('bookingId'));
        return b ? [this.toTraveller(b, 'SEAT_RELEASED', {}, `/cohorts/${b.cohort.slug}`)] : [];
      }
      case 'booking.cancelled': {
        if (str('reason') === 'WAITLIST_CLOSED') {
          const w = await this.booking(str('bookingId'));
          return w && !w.applicationId ? [this.toTraveller(w, 'WAITLIST_CLOSED', {}, '/bookings')] : []; // an application's own notice covers it
        }
        // Travellers who had paid were asked to choose instead (booking.cohort_choice).
        if (str('reason') !== 'COHORT_CANCELLED' || (str('from') !== 'PENDING_APPROVAL' && str('from') !== 'HELD')) return [];
        const b = await this.booking(str('bookingId'));
        return b ? [this.toTraveller(b, 'COHORT_CANCELLED', {})] : [];
      }
      case 'document.received':
      case 'document.approved':
      case 'document.needs_fixing': {
        const b = await this.booking(str('bookingId'));
        if (!b) return [];
        const item = (b.cohort.package.documentChecklist as unknown as ChecklistItem[]).find((i) => i.type === str('type'));
        const label = item?.label ?? 'document';
        const path = `/bookings/${b.id}/documents`;
        if (e.eventType === 'document.approved') return [this.toTraveller(b, 'DOCUMENT_APPROVED', { documentLabel: label }, path)];
        if (e.eventType === 'document.needs_fixing') return [this.toTraveller(b, 'DOCUMENT_NEEDS_FIXING', { documentLabel: label, reason: str('reason') ?? 'Please upload a clearer copy.', photoTip: item?.kind === 'FORM' ? '' : PHOTO_TIP }, path)];
        if (str('from') !== 'UPLOADING') return []; // only when it is first handed in (files and forms both start UPLOADING)
        return [this.toTraveller(b, 'DOCUMENT_RECEIVED', { documentLabel: label }, path), ...(await this.toOperator(b, 'OPERATOR_DOCUMENT_UPLOADED', { travellerName: fullName(b.user), documentLabel: label }, `/operator/bookings/${b.id}`))];
      }
      case 'booking.stage_changed': {
        const b = await this.booking(str('bookingId'));
        const to = str('to') as Stage | undefined;
        if (!b || !to) return [];
        const vars = { stageLabel: STAGE_LABELS[to], nextAction: travellerStageAction(to) };
        const path = to === 'VISA_REFUSED' ? `/bookings/${b.id}` : `/bookings/${b.id}/documents`;
        if (to !== 'VISA_APPROVED') return [this.toTraveller(b, 'STAGE_CHANGED', vars, path)];
        // The invite itself stays in Hajjly, for paid travellers only (T-10): the email links to the page that shows it.
        return [this.toTraveller(b, 'VISA_APPROVED', { ...vars, departureDate: lagos(b.cohort.departureDate, false), tripAction: b.groupChoice ? 'Join my group' : 'See my trip' }, b.groupChoice ? `/bookings/${b.id}/group` : `/bookings/${b.id}`)];
      }
      case 'cohort.confirmed': {
        const out: PlannedNotice[] = [];
        for (const { bookingId } of await this.bookings.paidTravellerIds(e.aggregateId)) {
          const b = await this.booking(bookingId);
          if (b) out.push(this.toTraveller(b, 'COHORT_CONFIRMED', { departureDate: lagos(b.cohort.departureDate, false) }));
        }
        return out;
      }
      case 'refund.completed':
      case 'refund.failed':
      case 'refund.requested': {
        const b = await this.booking(str('bookingId'));
        if (!b) return [];
        const amount = naira(str('amountMinor') ?? '0');
        if (e.eventType === 'refund.completed') return [this.toTraveller(b, 'REFUND_COMPLETED', { amount })];
        const admins = await this.users.activeUserIds({ role: 'ADMIN' });
        const key = e.eventType === 'refund.failed' ? 'ADMIN_REFUND_FAILED' : 'ADMIN_REFUND_TO_APPROVE';
        return admins.map((userId) => ({ userId, templateKey: key, vars: { amount, travellerName: fullName(b.user), bookingReference: b.reference, path: '/staff/refunds' } }));
      }
      case 'instalment.due_soon': {
        const b = await this.booking(str('bookingId'));
        const part = await this.prisma.instalment.findUnique({ where: { id: e.aggregateId } });
        if (!b || b.status !== 'PAID' || !part || part.paidAt) return []; // paid since
        const days = Number(p.daysLeft);
        return [this.toTraveller(b, 'INSTALMENT_DUE', { amount: naira(part.amountMinor), dueDate: longDay(part.dueAt), dueIn: days === 1 ? 'tomorrow' : `in ${days} days` }, `/bookings/${b.id}/pay`)];
      }
      case 'booking.moved': {
        const b = await this.booking(str('bookingId'));
        const from = await this.booking(str('fromBookingId'));
        if (!b || !from) return [];
        const out: PlannedNotice[] = [];
        if (p.missed && b.status === 'PAID') {
          out.push(this.toTraveller(b, 'SEAT_MOVED', { fromTitle: from.cohort.title, missedDate: b.missedDueAt ? longDay(b.missedDueAt, false) : '', travelDates: travelDates(b.cohort.departureDate, b.cohort.returnDate) }, '/bookings'));
        }
        if (p.missed && b.status === 'PAID' && b.keepTogether) {
          // Everyone who looks after this family, or travels in it on an account of their own.
          const managerId = b.managerId ?? b.userId;
          const others = await this.prisma.booking.count({ where: { cohortId: from.cohortId, status: 'PAID', OR: [{ managerId }, { userId: managerId }] } });
          if (others) out.push({ userId: managerId, templateKey: 'FAMILY_SEAT_MOVED', vars: { memberName: fullName(b.user), cohortTitle: b.cohort.title, fromTitle: from.cohort.title, path: '/account/family' } });
        }
        const travellerName = fullName(b.user);
        const [old, now] = [from.cohort.package.operator, b.cohort.package.operator];
        out.push(...(await this.toOperator(from, 'OPERATOR_BOOKING_MOVED', { travellerName, moveText: 'moved out of' }, '/operator')));
        out.push(...(await this.toOperator(b, 'OPERATOR_BOOKING_MOVED', { travellerName, moveText: 'moved into' }, `/operator/bookings/${b.id}`)));
        if (old.id !== now.id && b.carriedMinor > 0n) {
          const vars = { travellerName, bookingReference: b.reference, amount: naira(b.carriedMinor), fromOperator: old.name, toOperator: now.name, path: `/staff/bookings/${b.id}` };
          out.push(...(await this.users.activeUserIds({ role: 'ADMIN' })).map((userId) => ({ userId, templateKey: 'ADMIN_MOVE_TO_SETTLE', vars })));
        }
        return out;
      }
      case 'booking.choose_trip': {
        const b = await this.booking(str('bookingId'));
        if (!b || b.status !== 'TRANSFERRED' || b.transferredToId) return [];
        return [
          this.toTraveller(b, 'CHOOSE_NEXT_TRIP', { missedDate: b.missedDueAt ? longDay(b.missedDueAt, false) : '', amount: naira(await this.paidSoFar(b)) }, '/bookings'),
          ...(await this.toOperator(b, 'OPERATOR_BOOKING_MOVED', { travellerName: fullName(b.user), moveText: 'moved out of' }, '/operator')),
        ];
      }
      case 'booking.cohort_choice': {
        const b = await this.booking(str('bookingId'));
        if (!b?.choiceDueAt || b.status !== 'TRANSFERRED' || b.transferredToId) return [];
        return [this.toTraveller(b, 'COHORT_CHOICE', { amount: naira(await this.paidSoFar(b)), chooseBy: longDay(b.choiceDueAt) })];
      }
      case 'needs.saved':
      case 'visa.retry': {
        const b = await this.booking(str('bookingId'));
        if (!b || b.status !== 'PAID') return [];
        return this.toOperator(b, e.eventType === 'needs.saved' ? 'OPERATOR_NEEDS' : 'OPERATOR_VISA_RETRY', { travellerName: fullName(b.user) }, `/operator/bookings/${b.id}`);
      }
      case 'needs.replied': {
        const b = await this.booking(str('bookingId'));
        return b ? [this.toTraveller(b, 'NEEDS_REPLY', { operatorName: b.cohort.package.operator.name }, `/account/support?booking=${b.id}`)] : [];
      }
      case 'time_request.created':
      case 'time_request.approved':
      case 'time_request.declined': {
        const r = await this.prisma.timeRequest.findUnique({ where: { id: e.aggregateId } });
        const b = await this.booking(r?.bookingId);
        const part = r ? await this.prisma.instalment.findUnique({ where: { id: r.instalmentId } }) : null;
        if (!r || !b || !part) return [];
        const vars = { amount: naira(part.amountMinor), dueDate: longDay(e.eventType === 'time_request.approved' ? r.payBy : r.dueAt) };
        if (e.eventType === 'time_request.created') {
          const staff = [...(await this.users.activeUserIds({ role: 'ADMIN' })), ...(await this.users.activeUserIds({ role: 'AGENT' }))];
          return staff.map((userId) => ({ userId, templateKey: 'ADMIN_TIME_REQUEST', vars: { ...vars, travellerName: fullName(b.user), bookingReference: b.reference, path: '/staff/time-requests' } }));
        }
        const key = e.eventType === 'time_request.approved' ? 'MORE_TIME_APPROVED' : 'MORE_TIME_DECLINED';
        return [this.toTraveller(b, key, { ...vars, reason: r.note ?? 'Your batch’s plans don’t leave room to move this date.' }, `/bookings/${b.id}/time`)];
      }
      case 'waitlist.joined':
      case 'waitlist.seat_offered': {
        const b = await this.booking(str('bookingId'));
        if (!b || b.status !== (e.eventType === 'waitlist.joined' ? 'PENDING_APPROVAL' : 'HELD')) return [];
        return [this.toTraveller(b, e.eventType === 'waitlist.joined' ? 'WAITLIST_JOINED' : 'WAITLIST_SEAT', e.eventType === 'waitlist.joined' ? {} : { amount: naira(b.totalMinor), holdExpiresAt: b.holdExpiresAt ? lagos(b.holdExpiresAt) : '' })];
      }
      case 'payments.resumed': {
        const rows = await this.prisma.pauseAlert.findMany({ where: { noticeId: e.aggregateId } });
        return rows.map(({ userId }) => ({ userId, templateKey: 'PAYMENTS_RESUMED', vars: { path: '/bookings' } }));
      }
      case 'complaint.made':
      case 'complaint.review_asked':
      case 'complaint.answered': {
        const c = await this.prisma.complaint.findUnique({ where: { id: e.aggregateId } });
        if (!c) return [];
        const vars = { number: complaintNumber(c.number), answerBy: c.dueAt.toLocaleString('en-GB', { timeZone: 'Africa/Lagos', weekday: 'long', day: 'numeric', month: 'long' }) };
        const mine = (templateKey: string) => ({ userId: c.userId, templateKey, vars: { ...vars, path: '/support/complaint' } });
        if (e.eventType === 'complaint.answered') return [mine('COMPLAINT_ANSWERED')];
        // Only staff who may open it hear about it.
        const staff: string[] = [];
        for (const role of ['ADMIN', 'AGENT'] as const) {
          for (const id of await this.users.activeUserIds({ role })) if (role === 'ADMIN' || (await this.prisma.complaint.count({ where: { id: c.id, ...visibleTo({ id, role }) } }))) staff.push(id);
        }
        return [...(e.eventType === 'complaint.made' ? [mine('COMPLAINT_RECEIVED')] : []), ...staff.map((userId) => ({ userId, templateKey: 'STAFF_COMPLAINT', vars: { ...vars, path: '/staff/complaints' } }))];
      }
      case 'urgent.asked': {
        const b = await this.booking(str('bookingId'));
        if (!b) return [];
        const vars = { travellerName: fullName(b.user), cohortTitle: b.cohort.title, bookingReference: b.reference };
        const [admins, agents, operators] = [await this.users.activeUserIds({ role: 'ADMIN' }), await this.users.activeUserIds({ role: 'AGENT' }), await this.users.activeUserIds({ operatorId: b.cohort.package.operatorId })];
        return [...[...admins, ...agents].map((userId) => ({ userId, path: '/staff/urgent' })), ...operators.map((userId) => ({ userId, path: '/operator/urgent' }))].map(({ userId, path }) => ({ userId, templateKey: 'STAFF_URGENT', vars: { ...vars, path } }));
      }
      case 'urgent.taken': {
        const b = await this.booking(str('bookingId'));
        const [staff] = await this.users.contacts([str('staffId') ?? '']);
        return b ? [this.toTraveller(b, 'URGENT_TAKEN', { staffName: staff?.firstName ?? 'Someone from Hajjly' }, `/bookings/${b.id}/help`)] : [];
      }
      case 'account.close_asked': {
        const [who] = await this.users.contacts([e.aggregateId]);
        if (!who) return [];
        return (await this.users.activeUserIds({ role: 'ADMIN' })).map((userId) => ({ userId, templateKey: 'ADMIN_CLOSE_ACCOUNT', vars: { travellerName: fullName(who), path: `/staff/support/${str('threadId') ?? ''}` } }));
      }
      case 'support.staff_replied': {
        const userId = str('userId');
        return userId ? [{ userId, templateKey: 'SUPPORT_REPLY', vars: { subject: str('subject') ?? 'your request', path: `/support/${e.aggregateId}` } }] : [];
      }
      case 'support.opened': {
        const staff = [...(await this.users.activeUserIds({ role: 'ADMIN' })), ...(await this.users.activeUserIds({ role: 'AGENT' }))];
        return staff.map((userId) => ({
          userId,
          templateKey: 'STAFF_COMPLAINT',
          vars: { number: 'Support thread', answerBy: 'today', path: `/staff/support/${e.aggregateId}` },
        }));
      }
      case 'cohort.broadcast_sent': {
        const broadcast = await this.prisma.cohortBroadcast.findUnique({ where: { id: e.aggregateId } });
        if (!broadcast) return [];
        const bookings = await this.prisma.booking.findMany({
          where: { cohortId: broadcast.cohortId, status: 'PAID' },
          select: { id: true, userId: true },
          take: 500,
        });
        return bookings.map((b) => ({
          userId: b.userId,
          templateKey: 'SUPPORT_REPLY',
          vars: { subject: broadcast.subject, path: `/bookings/${b.id}` },
        }));
      }
      case 'traveller.chased': {
        const userId = str('userId');
        const bookingId = str('bookingId');
        return userId && bookingId
          ? [{ userId, templateKey: 'SUPPORT_REPLY', vars: { subject: 'Reminder: please complete your travel documents', path: `/bookings/${bookingId}/documents` } }]
          : [];
      }
      case 'escalation.created': {
        const admins = await this.users.activeUserIds({ role: 'ADMIN' });
        const kind = str('kind') ?? 'Escalation';
        return admins.map((userId) => ({
          userId,
          templateKey: 'ADMIN_TIME_REQUEST',
          vars: { travellerName: 'Agent escalation', bookingReference: kind, amount: kind, dueDate: 'today', path: '/staff/decisions' },
        }));
      }
      case 'worry.reported':
      case 'worry.updated': {
        const admins = await this.users.activeUserIds({ role: 'ADMIN' });
        return admins.map((userId) => ({
          userId,
          templateKey: 'STAFF_COMPLAINT',
          vars: { number: 'Private report', answerBy: 'today', path: '/staff/cases' },
        }));
      }
      case 'approval.approved':
      case 'approval.returned': {
        const approval = await this.prisma.twoPersonApproval.findUnique({ where: { id: e.aggregateId }, select: { requestedById: true, title: true } });
        if (!approval) return [];
        const label = e.eventType === 'approval.approved' ? `Approved: ${approval.title}` : `Returned: ${approval.title}`;
        return [{ userId: approval.requestedById, templateKey: 'SUPPORT_REPLY', vars: { subject: label, path: '/staff/approvals' } }];
      }
      case 'dispute.responded': {
        const admins = await this.users.activeUserIds({ role: 'ADMIN' });
        return admins.map((userId) => ({
          userId,
          templateKey: 'STAFF_COMPLAINT',
          vars: { number: 'Bank dispute', answerBy: 'updated', path: '/staff/disputes' },
        }));
      }
    }
    return [];
  }

  /** Absolute link for email, SMS and WhatsApp. */
  link(path: string): string {
    return `${this.config.WEB_ORIGIN.replace(/\/$/, '')}${path}`;
  }

  private async paidSoFar(b: BookingFileContext): Promise<bigint> {
    return paidTowards(b, await this.plans.of(this.prisma, b.id)).amount;
  }

  private booking(id: string | undefined): Promise<BookingFileContext | null> {
    return id ? this.bookings.fileContext(id) : Promise.resolve(null);
  }

  private toTraveller(b: BookingFileContext, templateKey: string, vars: Record<string, string>, path = `/bookings/${b.id}`): PlannedNotice {
    // Family without an account of their own: the person looking after their seat hears instead.
    const forFamily = !b.user.email && !b.user.phone && b.managerId;
    const title = forFamily ? `${b.cohort.title} (${b.user.firstName}’s seat)` : b.cohort.title;
    return { userId: forFamily || b.userId, templateKey, vars: { cohortTitle: title, bookingReference: b.reference, ...vars, path } };
  }

  private async toOperator(b: BookingFileContext, templateKey: string, vars: Record<string, string>, path: string): Promise<PlannedNotice[]> {
    const ids = await this.users.activeUserIds({ operatorId: b.cohort.package.operatorId });
    return ids.map((userId) => ({ userId, templateKey, vars: { cohortTitle: b.cohort.title, bookingReference: b.reference, ...vars, path } }));
  }
}
