import { Body, Controller, Get, Header, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import {
  COHORT_STATUSES,
  cohortCancelSchema,
  cohortListQuerySchema,
  createCohortSchema,
  proposeCohortSchema,
  tripInfoSchema,
  type TripInfo,
  updateCohortSchema,
  type CohortAdminView,
  type CohortDetail,
  type CohortSummary,
  type Page,
  type SeatCount,
} from '@hajjly/shared';
import { z } from 'zod';
import { ZodPipe } from '../../../platform/http/zod.pipe';
import { CurrentUser, Public, Roles, STAFF, type AuthUser } from '../../identity';
import { scopeOf } from '../scope';
import { CohortsService } from './cohorts.service';

/** T-03, T-04: what travellers (and anyone) can browse. */
@Public()
@Controller('cohorts')
export class PublicCohortsController {
  constructor(private readonly cohorts: CohortsService) {}

  @Get()
  @Header('Cache-Control', 'public, max-age=30, stale-while-revalidate=60')
  list(@Query(new ZodPipe(cohortListQuerySchema)) q: z.output<typeof cohortListQuerySchema>): Promise<Page<CohortSummary>> {
    return this.cohorts.listPublic(q);
  }

  @Get(':id/seats')
  @Header('Cache-Control', 'no-store')
  seats(@Param('id', ParseUUIDPipe) id: string): Promise<SeatCount> {
    return this.cohorts.seats(id);
  }

  @Get(':slug')
  @Header('Cache-Control', 'public, max-age=30, stale-while-revalidate=60')
  get(@Param('slug') slug: string): Promise<CohortDetail> {
    return this.cohorts.getPublic(slug);
  }
}

/** O-03: operators propose departures and see their own cohorts. */
@Roles('OPERATOR')
@Controller('operator')
export class OperatorCohortsController {
  constructor(private readonly cohorts: CohortsService) {}

  @Post('cohort-proposals')
  propose(@CurrentUser() user: AuthUser, @Body(new ZodPipe(proposeCohortSchema)) body: z.output<typeof proposeCohortSchema>): Promise<CohortAdminView> {
    return this.cohorts.propose(scopeOf(user), body);
  }

  @Get('cohorts')
  list(@CurrentUser() user: AuthUser): Promise<CohortAdminView[]> {
    return this.cohorts.listAdmin(scopeOf(user));
  }

  @Get('cohorts/:id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<CohortAdminView> {
    return this.cohorts.getAdmin(scopeOf(user), id);
  }
}

const staffListQuery = z.object({ status: z.enum(COHORT_STATUSES).optional() });

/** A-02: admins create, edit and publish cohorts. Agents can view. */
@Controller('staff/cohorts')
export class StaffCohortsController {
  constructor(private readonly cohorts: CohortsService) {}

  @Roles(...STAFF)
  @Get()
  list(@Query(new ZodPipe(staffListQuery)) q: z.output<typeof staffListQuery>): Promise<CohortAdminView[]> {
    return this.cohorts.listAdmin({ kind: 'STAFF' }, q.status);
  }

  @Roles(...STAFF)
  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string): Promise<CohortAdminView> {
    return this.cohorts.getAdmin({ kind: 'STAFF' }, id);
  }

  @Roles('ADMIN')
  @Post()
  create(@Body(new ZodPipe(createCohortSchema)) body: z.output<typeof createCohortSchema>): Promise<CohortAdminView> {
    return this.cohorts.propose({ kind: 'STAFF' }, body);
  }

  @Roles('ADMIN')
  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateCohortSchema)) body: z.output<typeof updateCohortSchema>): Promise<CohortAdminView> {
    return this.cohorts.update(id, body);
  }

  /** What travellers see on My trip, Travel pack and Today. Agents can read it; only admins change it. */
  @Roles(...STAFF)
  @Get(':id/trip-info')
  async tripInfo(@Param('id', ParseUUIDPipe) id: string): Promise<{ info: TripInfo | null }> {
    return { info: await this.cohorts.tripInfo(id) };
  }

  @Roles('ADMIN')
  @Put(':id/trip-info')
  async setTripInfo(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(tripInfoSchema)) body: z.output<typeof tripInfoSchema>): Promise<{ info: TripInfo }> {
    return { info: await this.cohorts.setTripInfo(id, body) };
  }

  @Roles('ADMIN')
  @Post(':id/publish')
  @HttpCode(HttpStatus.OK)
  publish(@Param('id', ParseUUIDPipe) id: string): Promise<CohortAdminView> {
    return this.cohorts.publish(id);
  }

  @Roles('ADMIN')
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(cohortCancelSchema)) body: z.output<typeof cohortCancelSchema>): Promise<CohortAdminView> {
    return this.cohorts.cancel(id, body.reason, user.id);
  }

  @Roles('ADMIN')
  @Post(':id/confirm')
  @HttpCode(HttpStatus.OK)
  confirm(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<CohortAdminView> {
    return this.cohorts.confirm(id, user.id);
  }
}
