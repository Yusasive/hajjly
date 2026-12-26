import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { renderTemplate, SAMPLE_VARIABLES, templateDefinition, TEMPLATES, unknownVariables, type Channel, type TemplateDefinition, type TemplatePreview, type TemplateView } from '@hajjly/shared';
import { AuditService } from '../../platform/audit/audit.service';
import { APP_CONFIG, AppConfig } from '../../platform/config/config';
import { ApiError } from '../../platform/http/api-error';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { notificationEmail } from './notification-email';

export interface EffectiveTemplate {
  def: TemplateDefinition;
  subject: string | null;
  body: string;
  version: number;
}

/**
 * A-10, TRD 11.3: admins override template wording without a release. The
 * code holds the defaults and the allowed variables; the database holds edits.
 * Every send reads the current row, so an edit applies to the next message.
 */
@Injectable()
export class TemplatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async effective(key: string, channel: Channel): Promise<EffectiveTemplate | null> {
    const def = templateDefinition(key);
    const fallback = def?.channels[channel];
    if (!def || !fallback) return null;
    const row = await this.prisma.notificationTemplate.findUnique({ where: { key_channel: { key, channel } } });
    return { def, subject: row ? row.subject : (fallback.subject ?? null), body: row?.body ?? fallback.body, version: row?.version ?? 0 };
  }

  async list(): Promise<TemplateView[]> {
    const rows = await this.prisma.notificationTemplate.findMany();
    const out: TemplateView[] = [];
    for (const def of TEMPLATES as readonly TemplateDefinition[]) {
      for (const [channel, d] of Object.entries(def.channels) as [Channel, { subject?: string; body: string }][]) {
        const row = rows.find((r) => r.key === def.key && r.channel === channel);
        out.push({
          key: def.key,
          channel,
          audience: def.audience,
          description: def.description,
          essential: def.essential,
          variables: [...def.variables],
          subject: row ? row.subject : (d.subject ?? null),
          body: row?.body ?? d.body,
          customised: !!row,
          version: row?.version ?? 0,
          updatedAt: row?.updatedAt.toISOString() ?? null,
        });
      }
    }
    return out;
  }

  async update(adminId: string, key: string, channel: Channel, input: { subject?: string; body: string }): Promise<TemplateView> {
    const def = this.assertKnown(key, channel);
    this.assertVariables(def, channel, input);
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.notificationTemplate.findUnique({ where: { key_channel: { key, channel } } });
      const saved = await tx.notificationTemplate.upsert({
        where: { key_channel: { key, channel } },
        create: { key, channel, subject: input.subject ?? null, body: input.body, essential: def.essential, version: 1, updatedById: adminId },
        update: { subject: input.subject ?? null, body: input.body, version: { increment: 1 }, updatedById: adminId },
      });
      await this.audit.record(tx, { action: 'TEMPLATE_UPDATED', entityType: 'NotificationTemplate', entityId: saved.id, before: before ? { subject: before.subject, body: before.body, version: before.version } : null, after: { key, channel, subject: saved.subject, body: saved.body, version: saved.version } });
    });
    return (await this.list()).find((t) => t.key === key && t.channel === channel)!;
  }

  /** Renders the given (unsaved) or current wording with sample data. */
  async preview(key: string, channel: Channel, input?: { subject?: string; body: string }): Promise<TemplatePreview> {
    const def = this.assertKnown(key, channel);
    if (input) this.assertVariables(def, channel, input);
    const t = input ? { subject: input.subject ?? null, body: input.body } : await this.effective(key, channel);
    const subject = t!.subject ? renderTemplate(t!.subject, SAMPLE_VARIABLES) : null;
    const body = renderTemplate(t!.body, SAMPLE_VARIABLES);
    return { subject, body, ...(channel === 'EMAIL' ? { html: notificationEmail(key, subject ?? '', body, SAMPLE_VARIABLES, this.config.WEB_ORIGIN) } : {}) };
  }

  private assertKnown(key: string, channel: Channel): TemplateDefinition {
    const def = templateDefinition(key);
    if (!def || !def.channels[channel]) throw ApiError.notFound('No such template for this channel.');
    return def;
  }

  private assertVariables(def: TemplateDefinition, channel: Channel, input: { subject?: string; body: string }): void {
    const unknown = unknownVariables(def, `${input.subject ?? ''} ${input.body}`);
    if (unknown.length) {
      throw new ApiError('VALIDATION_FAILED', `Unknown variable${unknown.length > 1 ? 's' : ''}: ${unknown.join(', ')}.`, HttpStatus.BAD_REQUEST, { fields: { body: [`Use only: ${def.variables.join(', ')}`] }, unknown });
    }
    if (channel === 'EMAIL' && !input.subject?.trim()) throw new ApiError('VALIDATION_FAILED', 'Emails need a subject.', HttpStatus.BAD_REQUEST, { fields: { subject: ['Required for email'] } });
    if (channel === 'SMS' && input.body.length > 480) throw new ApiError('VALIDATION_FAILED', 'Keep SMS under 480 characters (3 messages).', HttpStatus.BAD_REQUEST, { fields: { body: ['Too long for SMS'] } });
  }
}
