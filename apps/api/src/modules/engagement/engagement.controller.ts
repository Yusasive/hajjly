import { Body, Controller, ForbiddenException, Get, Header, Headers, HttpCode, HttpStatus, Inject, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { CHANNELS, notificationPrefsSchema, updateTemplateSchema, type Channel, type NoticeList, type NotificationPrefs, type TemplatePreview, type TemplateView } from '@hajjly/shared';
import type { Request } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { parseTermiiReport, parseWhatsAppStatuses } from '../../integrations/messaging/delivery-reports';
import { APP_CONFIG, AppConfig } from '../../platform/config/config';
import { ApiError } from '../../platform/http/api-error';
import { ZodPipe } from '../../platform/http/zod.pipe';
import { AnyRole, CurrentUser, Public, Roles, SkipCsrf, type AuthUser } from '../identity';
import { NotificationsService } from './notifications.service';
import { DeliveryQueue } from './delivery-queue';
import { TemplatesService } from './templates.service';

/** PRD 9: in-app notices and channel preferences, for every signed-in user. */
@AnyRole()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  inbox(@CurrentUser() user: AuthUser): Promise<NoticeList> {
    return this.notifications.inbox(user.id);
  }

  @Post('read-all')
  @HttpCode(HttpStatus.OK)
  readAll(@CurrentUser() user: AuthUser): Promise<NoticeList> {
    return this.notifications.markRead(user.id);
  }

  @Post(':id/read')
  @HttpCode(HttpStatus.OK)
  read(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<NoticeList> {
    return this.notifications.markRead(user.id, id);
  }

  @Get('preferences')
  prefs(@CurrentUser() user: AuthUser): Promise<NotificationPrefs> {
    return this.notifications.prefs(user.id);
  }

  @Patch('preferences')
  setPrefs(@CurrentUser() user: AuthUser, @Body(new ZodPipe(notificationPrefsSchema)) body: z.output<typeof notificationPrefsSchema>): Promise<NotificationPrefs> {
    return this.notifications.setPrefs(user.id, body.channels);
  }
}

const channelParam = z.enum(CHANNELS);
const previewSchema = updateTemplateSchema.partial().extend({ body: z.string().max(5000).optional() });

/** A-10, TRD 11.3: admins edit templates with a preview; edits apply to the next message. */
@Roles('ADMIN')
@Controller('staff/templates')
export class StaffTemplatesController {
  constructor(private readonly templates: TemplatesService) {}

  @Get()
  list(): Promise<TemplateView[]> {
    return this.templates.list();
  }

  @Patch(':key/:channel')
  update(@CurrentUser() user: AuthUser, @Param('key') key: string, @Param('channel', new ZodPipe(channelParam)) channel: Channel, @Body(new ZodPipe(updateTemplateSchema)) body: z.output<typeof updateTemplateSchema>): Promise<TemplateView> {
    return this.templates.update(user.id, key, channel, body);
  }

  @Post(':key/:channel/preview')
  @HttpCode(HttpStatus.OK)
  preview(@Param('key') key: string, @Param('channel', new ZodPipe(channelParam)) channel: Channel, @Body(new ZodPipe(previewSchema)) body: z.output<typeof previewSchema>): Promise<TemplatePreview> {
    return this.templates.preview(key, channel, body.body ? { subject: body.subject, body: body.body } : undefined);
  }
}

/**
 * Delivery reports (TRD 10.2). Authenticated by the provider's signature, not
 * cookies. Answers fast; the worker applies the reports.
 */
@Public()
@SkipCsrf()
@SkipThrottle()
@Controller('webhooks')
export class DeliveryWebhooksController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly delivery: DeliveryQueue,
  ) {}

  @Post('termii')
  @HttpCode(HttpStatus.OK)
  async termii(@Req() req: RawBodyRequest<Request>, @Headers('x-termii-signature') signature?: string): Promise<{ received: true }> {
    const reports = this.config.TERMII_WEBHOOK_SECRET && req.rawBody ? parseTermiiReport(req.rawBody, signature, this.config.TERMII_WEBHOOK_SECRET) : null;
    if (!reports) throw ApiError.unauthenticated('Invalid signature.');
    await this.delivery.add(reports);
    return { received: true };
  }

  /** Meta's subscription check: echo the challenge when the verify token matches. */
  @Get('whatsapp')
  @Header('Content-Type', 'text/plain; charset=utf-8')
  verify(@Query('hub.mode') mode?: string, @Query('hub.verify_token') token?: string, @Query('hub.challenge') challenge?: string): string {
    const expected = this.config.WHATSAPP_VERIFY_TOKEN;
    const validToken =
      typeof token === 'string' &&
      typeof expected === 'string' &&
      Buffer.byteLength(token, 'utf8') === Buffer.byteLength(expected, 'utf8') &&
      timingSafeEqual(Buffer.from(token, 'utf8'), Buffer.from(expected, 'utf8'));
    if (mode !== 'subscribe' || !validToken || !challenge) throw new ForbiddenException();
    return challenge;
  }

  @Post('whatsapp')
  @HttpCode(HttpStatus.OK)
  async whatsapp(@Req() req: RawBodyRequest<Request>, @Headers('x-hub-signature-256') signature?: string): Promise<{ received: true }> {
    const reports = this.config.WHATSAPP_APP_SECRET && req.rawBody ? parseWhatsAppStatuses(req.rawBody, signature, this.config.WHATSAPP_APP_SECRET) : null;
    if (!reports) throw ApiError.unauthenticated('Invalid signature.');
    await this.delivery.add(reports);
    return { received: true };
  }
}
