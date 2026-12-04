import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { createStaffUserSchema, type StaffUserView } from '@hajjly/shared';
import { z } from 'zod';
import { ZodPipe } from '../../../platform/http/zod.pipe';
import type { AuthUser } from '../auth/auth.types';
import { CurrentUser, Roles } from '../auth/decorators';
import { StaffUsersService } from './staff-users.service';

const statusSchema = z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']) });

/** A-01: admins manage staff roles. */
@Roles('ADMIN')
@Controller('staff/staff-users')
export class StaffUsersController {
  constructor(private readonly staff: StaffUsersService) {}

  @Get()
  list(): Promise<StaffUserView[]> {
    return this.staff.listStaff();
  }

  @Post()
  create(@Body(new ZodPipe(createStaffUserSchema)) body: z.output<typeof createStaffUserSchema>): Promise<StaffUserView> {
    return this.staff.createStaff(body);
  }

  @Post(':id/status')
  @HttpCode(HttpStatus.OK)
  setStatus(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(statusSchema)) body: z.output<typeof statusSchema>): Promise<StaffUserView> {
    return this.staff.setStatus(actor.id, id, body.status);
  }

  @Post(':id/reset-mfa')
  @HttpCode(HttpStatus.NO_CONTENT)
  resetMfa(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.staff.resetMfa(actor.id, id);
  }
}
