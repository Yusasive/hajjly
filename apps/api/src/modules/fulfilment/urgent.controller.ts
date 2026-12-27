import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { closeUrgentSchema, operatorUrgentSchema, urgentHelpSchema, type UrgentCaseView, type UrgentHelpView } from '@hajjly/shared';
import type { z } from 'zod';
import { ZodPipe } from '../../platform/http/zod.pipe';
import { CurrentUser, Roles, STAFF, type AuthUser } from '../identity';
import { UrgentService } from './urgent.service';

@Roles('TRAVELLER')
@Controller('bookings/:id/urgent-help')
export class TravellerUrgentController {
  constructor(private readonly urgent: UrgentService) {}

  @Get()
  latest(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<{ help: UrgentHelpView | null }> {
    return this.urgent.latest(user.id, id);
  }

  @Post()
  ask(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(urgentHelpSchema)) body: z.output<typeof urgentHelpSchema>): Promise<UrgentHelpView> {
    return this.urgent.ask(user.id, id, body);
  }
}

@Roles('OPERATOR', ...STAFF)
@Controller('urgent-cases')
export class UrgentCasesController {
  constructor(private readonly urgent: UrgentService) {}

  @Get()
  list(@CurrentUser() user: AuthUser): Promise<UrgentCaseView[]> {
    return this.urgent.list(user);
  }

  @Post(':id/take')
  @HttpCode(HttpStatus.OK)
  take(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<UrgentCaseView> {
    return this.urgent.take(user, id);
  }

  @Post(':id/close')
  @HttpCode(HttpStatus.OK)
  close(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(closeUrgentSchema)) body: z.output<typeof closeUrgentSchema>): Promise<UrgentCaseView> {
    return this.urgent.close(user, id, body.note);
  }

  @Roles('OPERATOR')
  @Post('operator')
  openByOperator(@CurrentUser() user: AuthUser, @Body(new ZodPipe(operatorUrgentSchema)) body: z.output<typeof operatorUrgentSchema>): Promise<UrgentCaseView> {
    return this.urgent.askByOperator(user, body);
  }
}
