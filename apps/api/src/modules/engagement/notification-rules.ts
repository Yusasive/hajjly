import { Inject, Injectable } from '@nestjs/common';
import { STAGE_LABELS, travellerStageAction, type ChecklistItem, type Stage } from '@hajjly/shared';
import { APP_CONFIG, AppConfig } from '../../platform/config/config';
import type { PublishedEvent } from '../../platform/outbox/outbox.service';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { BookingsService, type BookingFileContext } from '../booking';
import { UsersService } from '../identity';

/** One message to plan: who, which template, and its variables (path is the in-app link). */
export interface PlannedNotice {
  userId: string;
  templateKey: string;
  vars: Record<string, string>;
}

const lagos = (d: Date | string, withTime = true) =>
  new Date(d).toLocaleString('en-GB', { timeZone: 'Africa/Lagos', weekday: 'short', day: 'numeric', month: 'short', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : { year: 'numeric' }) });
/** ₦4,250,000 (kobo only when there are some): short enough for SMS. */
const naira = (minor: bigint | string | number) => `₦${(Number(minor) / 100).toLocaleString('en-NG', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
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
  ] as const;

  async plan(e: PublishedEvent): Promise<PlannedNotice[]> {
    const p = e.payload as Record<string, unknown>;
    const str = (k: string) => (typeof p[k] === 'string' ? (p[k] as string) : undefined);

    switch (e.eventType) {
      case 'booking.held': {
        if (str('from') === 'PENDING_APPROVAL') return []; // the approval notice covers it
        const b = await this.booking(str('bookingId'));
        if (!b || b.status !== 'HELD') return [];
        return [this.toTraveller(b, 'SEAT_HELD', { amount: naira(b.totalMinor), holdExpiresAt: b.holdExpiresAt ? lagos(b.holdExpiresAt) : '' })];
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
        return [this.toTraveller(b, key, { holdExpiresAt: b.holdExpiresAt ? lagos(b.holdExpiresAt) : '', reason: app?.reviewNote ?? 'No reason was given.' })];
      }
      case 'booking.hold_reminder': {
        const b = await this.booking(str('bookingId'));
        if (!b || b.status !== 'HELD') return [];
        return [this.toTraveller(b, 'PAYMENT_DUE_SOON', { hoursLeft: String(p.hoursLeft ?? ''), holdExpiresAt: b.holdExpiresAt ? lagos(b.holdExpiresAt) : '', amount: naira(b.totalMinor) })];
      }
      case 'payment.succeeded': {
        const b = await this.booking(str('bookingId'));
        if (!b || b.status !== 'PAID') return []; // money we could not keep is handled by the refund flow
        return [this.toTraveller(b, 'PAYMENT_RECEIVED', { amount: naira(String(p.amountMinor ?? b.totalMinor)) }, `/bookings/${b.id}/documents`)];
      }
      case 'booking.paid': {
        const b = await this.booking(str('bookingId'));
        if (!b) return [];
        return this.toOperator(b, 'OPERATOR_NEW_BOOKING', { travellerName: fullName(b.user), amount: naira(b.totalMinor) }, `/operator/bookings/${b.id}`);
      }
      case 'booking.expired': {
        const b = await this.booking(str('bookingId'));
        return b ? [this.toTraveller(b, 'SEAT_RELEASED', {}, `/cohorts/${b.cohort.slug}`)] : [];
      }
      case 'booking.cancelled': {
        if (str('reason') !== 'COHORT_CANCELLED') return [];
        const b = await this.booking(str('bookingId'));
        return b ? [this.toTraveller(b, 'COHORT_CANCELLED', {})] : [];
      }
      case 'document.received':
      case 'document.approved':
      case 'document.needs_fixing': {
        const b = await this.booking(str('bookingId'));
        if (!b) return [];
        const label = (b.cohort.package.documentChecklist as unknown as ChecklistItem[]).find((i) => i.type === str('type'))?.label ?? 'document';
        const path = `/bookings/${b.id}/documents`;
        if (e.eventType === 'document.approved') return [this.toTraveller(b, 'DOCUMENT_APPROVED', { documentLabel: label }, path)];
        if (e.eventType === 'document.needs_fixing') return [this.toTraveller(b, 'DOCUMENT_NEEDS_FIXING', { documentLabel: label, reason: str('reason') ?? 'Please upload a clearer copy.' }, path)];
        if (str('from') !== 'UPLOADING') return []; // only when it is first handed in (files and forms both start UPLOADING)
        return [this.toTraveller(b, 'DOCUMENT_RECEIVED', { documentLabel: label }, path), ...(await this.toOperator(b, 'OPERATOR_DOCUMENT_UPLOADED', { travellerName: fullName(b.user), documentLabel: label }, `/operator/bookings/${b.id}`))];
      }
      case 'booking.stage_changed': {
        const b = await this.booking(str('bookingId'));
        const to = str('to') as Stage | undefined;
        if (!b || !to) return [];
        return [this.toTraveller(b, 'STAGE_CHANGED', { stageLabel: STAGE_LABELS[to], nextAction: travellerStageAction(to) }, `/bookings/${b.id}/documents`)];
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
      case 'support.staff_replied': {
        const userId = str('userId');
        return userId ? [{ userId, templateKey: 'SUPPORT_REPLY', vars: { subject: str('subject') ?? 'your request', path: `/support/${e.aggregateId}` } }] : [];
      }
    }
    return [];
  }

  /** Absolute link for email, SMS and WhatsApp. */
  link(path: string): string {
    return `${this.config.WEB_ORIGIN.replace(/\/$/, '')}${path}`;
  }

  private booking(id: string | undefined): Promise<BookingFileContext | null> {
    return id ? this.bookings.fileContext(id) : Promise.resolve(null);
  }

  private toTraveller(b: BookingFileContext, templateKey: string, vars: Record<string, string>, path = `/bookings/${b.id}`): PlannedNotice {
    return { userId: b.userId, templateKey, vars: { cohortTitle: b.cohort.title, bookingReference: b.reference, ...vars, path } };
  }

  private async toOperator(b: BookingFileContext, templateKey: string, vars: Record<string, string>, path: string): Promise<PlannedNotice[]> {
    const ids = await this.users.activeUserIds({ operatorId: b.cohort.package.operatorId });
    return ids.map((userId) => ({ userId, templateKey, vars: { cohortTitle: b.cohort.title, bookingReference: b.reference, ...vars, path } }));
  }
}
