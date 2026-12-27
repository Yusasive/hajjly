import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { newThreadSchema, replySchema, SUPPORT_STATUSES, updateThreadSchema, type SupportThreadView } from '@hajjly/shared';
import { z } from 'zod';
import { ZodPipe } from '../../platform/http/zod.pipe';
import { CurrentUser, Roles, STAFF, type AuthUser } from '../identity';
import { SupportService } from './support.service';

/** T-11: a traveller's own support threads. */
@Roles('TRAVELLER')
@Controller('support/threads')
export class TravellerSupportController {
  constructor(private readonly support: SupportService) {}

  @Get()
  list(@CurrentUser() user: AuthUser): Promise<SupportThreadView[]> {
    return this.support.listForTraveller(user.id);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body(new ZodPipe(newThreadSchema)) body: z.output<typeof newThreadSchema>): Promise<SupportThreadView> {
    return this.support.create(user.id, body);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<SupportThreadView> {
    return this.support.getForTraveller(user.id, id);
  }

  @Post(':id/messages')
  reply(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(replySchema)) body: z.output<typeof replySchema>): Promise<SupportThreadView> {
    return this.support.replyAsTraveller(user.id, id, body.body);
  }
}

const inboxQuery = z.object({
  status: z.enum(SUPPORT_STATUSES).optional(),
  mine: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  unassigned: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
});

/** A-06: the staff inbox with status and assignee. */
@Roles(...STAFF)
@Controller('staff/support/threads')
export class StaffSupportController {
  constructor(private readonly support: SupportService) {}

  @Get()
  inbox(@CurrentUser() user: AuthUser, @Query(new ZodPipe(inboxQuery)) q: z.output<typeof inboxQuery>): Promise<SupportThreadView[]> {
    return this.support.inbox(user, q);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string): Promise<SupportThreadView> {
    return this.support.getForStaff(id);
  }

  @Post(':id/messages')
  reply(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(replySchema)) body: z.output<typeof replySchema>): Promise<SupportThreadView> {
    return this.support.replyAsStaff(user, id, body.body, body.internal ?? false);
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateThreadSchema)) body: z.output<typeof updateThreadSchema>): Promise<SupportThreadView> {
    return this.support.update(user, id, body);
  }
}

/** Artboard 22: messages between an operator and Hajjly. */
@Roles('OPERATOR')
@Controller('operator/messages/threads')
export class OperatorSupportController {
  constructor(private readonly support: SupportService) {}

  @Get()
  list(@CurrentUser() user: AuthUser): Promise<SupportThreadView[]> {
    return this.support.listForOperator(user);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body(new ZodPipe(newThreadSchema)) body: z.output<typeof newThreadSchema>): Promise<SupportThreadView> {
    return this.support.createForOperator(user, body);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<SupportThreadView> {
    return this.support.getForOperator(user, id);
  }

  @Post(':id/messages')
  reply(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(replySchema)) body: z.output<typeof replySchema>): Promise<SupportThreadView> {
    return this.support.replyAsOperator(user, id, body.body);
  }
}
