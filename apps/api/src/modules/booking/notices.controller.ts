import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { createSiteNoticeSchema, type SiteStatusView, type StaffSiteNoticeView } from '@hajjly/shared';
import type { z } from 'zod';
import { ZodPipe } from '../../platform/http/zod.pipe';
import { AnyRole, CurrentUser, Roles, type AuthUser } from '../identity';
import { PausesService } from './pauses.service';

/** What travellers and operators should know right now, including whether payments work. */
@Roles('TRAVELLER')
@Controller('site-status')
export class SiteStatusController {
  constructor(private readonly pauses: PausesService) {}

  @AnyRole()
  @Get()
  status(@CurrentUser() user: AuthUser): Promise<SiteStatusView> {
    return this.pauses.status(user.id);
  }

  @Post('tell-me')
  @HttpCode(HttpStatus.OK)
  tellMe(@CurrentUser() user: AuthUser): Promise<SiteStatusView> {
    return this.pauses.tellMe(user.id);
  }
}

@Roles('ADMIN')
@Controller('staff/notices')
export class StaffNoticesController {
  constructor(private readonly pauses: PausesService) {}

  @Get()
  list(): Promise<StaffSiteNoticeView[]> {
    return this.pauses.list();
  }

  @Post()
  start(@CurrentUser() admin: AuthUser, @Body(new ZodPipe(createSiteNoticeSchema)) body: z.output<typeof createSiteNoticeSchema>): Promise<StaffSiteNoticeView[]> {
    return this.pauses.start(admin.id, body);
  }

  @Post(':id/end')
  @HttpCode(HttpStatus.OK)
  end(@CurrentUser() admin: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<StaffSiteNoticeView[]> {
    return this.pauses.end(admin.id, id);
  }
}
