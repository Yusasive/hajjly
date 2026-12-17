import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma, type Notification } from '@prisma/client';
import { OPTIONAL_CHANNELS, renderTemplate, templateDefinition, type Channel, type NoticeList, type NotificationPrefs, type OptionalChannel } from '@hajjly/shared';
import { EMAIL_PROVIDER, type EmailProvider } from '../../integrations/email/email.provider';
import { renderHajjlyEmail } from '../../integrations/email/email-template';
import type { DeliveryReport } from '../../integrations/messaging/delivery-reports';
import { WHATSAPP_PROVIDER, type WhatsAppProvider } from '../../integrations/messaging/whatsapp.provider';
import { SMS_PROVIDER, type SmsProvider } from '../../integrations/sms/sms.provider';
import { APP_CONFIG, AppConfig } from '../../platform/config/config';
import type { PublishedEvent } from '../../platform/outbox/outbox.service';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { UsersService, type Contact } from '../identity';
import { NotificationRules } from './notification-rules';
import { NotificationStateMachine } from './notification.state-machine';
import { TemplatesService } from './templates.service';

const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';

/**
 * TRD 11.1 steps 2 to 4: plan notices from an event, one row per recipient and
 * channel (the unique key makes a redelivered event a no-op), then send each
 * row with the template as it is at send time.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: NotificationRules,
    private readonly templates: TemplatesService,
    private readonly users: UsersService,
    private readonly states: NotificationStateMachine,
    @Inject(EMAIL_PROVIDER) private readonly email: EmailProvider,
    @Inject(SMS_PROVIDER) private readonly sms: SmsProvider,
    @Inject(WHATSAPP_PROVIDER) private readonly whatsapp: WhatsAppProvider,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Returns the IDs of new rows that need a send job (in-app rows are complete on creation). */
  async dispatch(event: PublishedEvent): Promise<string[]> {
    const planned = await this.rules.plan(event);
    if (!planned.length) return [];
    const contacts = new Map((await this.users.contacts(planned.map((p) => p.userId))).map((c) => [c.id, c]));
    const toSend: string[] = [];

    for (const notice of planned) {
      const def = templateDefinition(notice.templateKey);
      const contact = contacts.get(notice.userId);
      if (!def || !contact || contact.status !== 'ACTIVE') continue;
      const vars = { firstName: contact.firstName ?? 'there', ...notice.vars, link: this.rules.link(notice.vars.path ?? '/') };

      for (const channel of Object.keys(def.channels) as Channel[]) {
        if (!this.canReach(contact, channel, def.essential)) continue;
        let rendered: { subject: string | null; body: string } | null = null;
        if (channel === 'IN_APP') {
          const t = await this.templates.effective(def.key, channel);
          rendered = { subject: t?.subject ? renderTemplate(t.subject, vars) : null, body: renderTemplate(t!.body, vars) };
        }
        try {
          const row = await this.prisma.notification.create({
            data: {
              userId: contact.id,
              templateKey: def.key,
              channel,
              eventId: event.eventId,
              essential: def.essential,
              payload: vars,
              ...(rendered ? { status: 'SENT', sentAt: new Date(), subject: rendered.subject, body: rendered.body } : {}),
            },
          });
          if (channel !== 'IN_APP') toSend.push(row.id);
        } catch (err) {
          if (!isUniqueViolation(err)) throw err; // already planned for this event: send once
        }
      }
    }
    return toSend;
  }

  /** Renders with the current template and hands the message to the provider. Throws to let the queue retry. */
  async send(notificationId: string): Promise<'SENT' | 'SKIPPED'> {
    const n = await this.prisma.notification.findUnique({ where: { id: notificationId } });
    if (!n || n.status !== 'QUEUED') return 'SKIPPED';
    const [contact] = await this.users.contacts([n.userId]);
    const t = await this.templates.effective(n.templateKey, n.channel as Channel);
    if (!contact || !t) {
      await this.prisma.$transaction((tx) => this.states.transition(tx, n.id, 'FAILED', { error: 'Recipient or template no longer exists' }));
      return 'SKIPPED';
    }
    const vars = n.payload as Record<string, string>;
    const subject = t.subject ? renderTemplate(t.subject, vars) : null;
    const body = renderTemplate(t.body, vars);

    await this.prisma.notification.update({ where: { id: n.id }, data: { attempts: { increment: 1 } } });
    let providerRef: string | undefined;
    if (n.channel === 'EMAIL') {
      const title = subject ?? 'Hajjly update';
      const html = renderHajjlyEmail({
        eyebrow: 'Journey Update',
        title,
        paragraphs: body.split(/\n{2,}/),
        cta: { label: 'Open Hajjly', url: `${this.config.WEB_ORIGIN}/bookings` },
      });
      providerRef = (await this.email.send({ to: contact.email!, subject: title, text: body, html })).providerRef;
    }
    else if (n.channel === 'SMS') providerRef = (await this.sms.send({ to: contact.phone!, body, kind: 'TRANSACTIONAL' })).providerRef;
    else if (n.channel === 'WHATSAPP') {
      providerRef = (await this.whatsapp.send({ to: contact.phone!, template: n.templateKey.toLowerCase(), language: this.config.WHATSAPP_LANGUAGE, params: body.split('|').map((s) => s.trim()) })).providerRef;
    }
    await this.prisma.$transaction((tx) => this.states.transition(tx, n.id, 'SENT', { providerRef: providerRef ?? null, sentAt: new Date(), subject, body, error: null }));
    return 'SENT';
  }

  /**
   * Final failure (after retries, or a FAILED delivery report). TRD 11.1 step 4:
   * an essential SMS falls back to email. Returns the fallback's ID to send, if any.
   */
  async failed(notificationId: string, error: string): Promise<string | null> {
    const n = await this.prisma.$transaction((tx) => this.states.transition(tx, notificationId, 'FAILED', { error: error.slice(0, 500) }));
    if (!n) return null;
    this.logger.warn({ notificationId, channel: n.channel, templateKey: n.templateKey, error }, 'Notification failed');
    if (!n.essential || n.channel !== 'SMS') return null;
    const [contact] = await this.users.contacts([n.userId]);
    if (!contact?.email || !templateDefinition(n.templateKey)?.channels.EMAIL) return null;
    try {
      const fallback = await this.prisma.notification.create({
        data: { userId: n.userId, templateKey: n.templateKey, channel: 'EMAIL', eventId: n.eventId ?? `fallback:${n.id}`, essential: true, payload: n.payload as Prisma.InputJsonValue, fallbackFor: n.id },
      });
      return fallback.id;
    } catch (err) {
      if (isUniqueViolation(err)) return null; // an email for this event already exists
      throw err;
    }
  }

  /** Termii and WhatsApp delivery reports. Returns fallback IDs to send. */
  async applyDeliveryReports(reports: DeliveryReport[]): Promise<string[]> {
    const fallbacks: string[] = [];
    for (const r of reports) {
      const rows = await this.prisma.notification.findMany({ where: { providerRef: r.providerRef } });
      for (const n of rows) {
        if (r.status === 'DELIVERED') await this.prisma.$transaction((tx) => this.states.transition(tx, n.id, 'DELIVERED'));
        if (r.status === 'FAILED') {
          const id = await this.failed(n.id, r.error ?? 'Provider reported delivery failure');
          if (id) fallbacks.push(id);
        }
      }
    }
    return fallbacks;
  }

  // ------------------------------------------------------------ In-app and preferences

  async inbox(userId: string): Promise<NoticeList> {
    const [rows, unread] = await Promise.all([
      this.prisma.notification.findMany({ where: { userId, channel: 'IN_APP' }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.prisma.notification.count({ where: { userId, channel: 'IN_APP', readAt: null } }),
    ]);
    return {
      unread,
      items: rows.map((n: Notification) => ({
        id: n.id,
        templateKey: n.templateKey,
        subject: n.subject,
        body: n.body ?? '',
        link: ((n.payload as Record<string, string>).path as string | undefined) ?? null,
        read: !!n.readAt,
        createdAt: n.createdAt.toISOString(),
      })),
    };
  }

  async markRead(userId: string, id?: string): Promise<NoticeList> {
    await this.prisma.notification.updateMany({ where: { userId, channel: 'IN_APP', readAt: null, ...(id ? { id } : {}) }, data: { readAt: new Date() } });
    return this.inbox(userId);
  }

  async prefs(userId: string): Promise<NotificationPrefs> {
    const [c] = await this.users.contacts([userId]);
    return { channels: (c!.notificationChannels as OptionalChannel[]).filter((x) => (OPTIONAL_CHANNELS as readonly string[]).includes(x)), available: this.available(c!) };
  }

  async setPrefs(userId: string, channels: OptionalChannel[]): Promise<NotificationPrefs> {
    await this.users.setNotificationChannels(userId, channels);
    return this.prefs(userId);
  }

  // ------------------------------------------------------------ Helpers

  private available(c: Contact): OptionalChannel[] {
    return [...(c.email ? (['EMAIL'] as const) : []), ...(c.phone ? (['SMS'] as const) : []), ...(c.phone && this.whatsapp.enabled ? (['WHATSAPP'] as const) : [])];
  }

  /** PRD 9: essential notices ignore preferences, but a channel still needs an address. */
  private canReach(c: Contact, channel: Channel, essential: boolean): boolean {
    if (channel === 'IN_APP') return true;
    if (!this.available(c).includes(channel)) return false;
    return essential || c.notificationChannels.includes(channel);
  }
}
