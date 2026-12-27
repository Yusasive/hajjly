import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  acceptTermsSchema,
  addFamilySchema,
  APPLICATION_STATUSES,
  applicationDecisionSchema,
  cancelBookingSchema,
  communityApplicationSchema,
  keepTogetherSchema,
  moveSchema,
  timeDecisionSchema,
  timeRequestSchema,
  type ApplicationReviewView,
  type BookingView,
  type CohortBookingRow,
  type DecisionResult,
  type MoveOption,
  type TimeRequestView,
  type WaitingCount,
} from '@hajjly/shared';
import { z } from 'zod';
import { ZodPipe } from '../../platform/http/zod.pipe';
import { CurrentUser, Roles, STAFF, type AuthUser } from '../identity';
import { ApplicationsService } from './applications.service';
import { BookingsService } from './bookings.service';
import { FamilyService } from './family.service';
import { MovesService } from './moves.service';
import { PlansService } from './plans.service';
import { WaitingListService } from './waiting-list.service';

/** T-05, T-06: traveller reservations, applications and bookings. */
@Roles('TRAVELLER')
@Controller()
export class TravellerBookingsController {
  constructor(
    private readonly bookings: BookingsService,
    private readonly plans: PlansService,
    private readonly moves: MovesService,
    private readonly family: FamilyService,
    private readonly waitingList: WaitingListService,
  ) {}

  @Post('cohorts/:id/reservations')
  reserve(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) cohortId: string): Promise<BookingView> {
    return this.bookings.reserve(user.id, cohortId);
  }

  @Get('cohorts/:id/waiting-list')
  waiting(@Param('id', ParseUUIDPipe) cohortId: string): Promise<WaitingCount> {
    return this.waitingList.count(cohortId);
  }

  /** Joining a full trip's list. Leaving it is cancelling the booking. */
  @Post('cohorts/:id/waiting-list')
  joinWaitingList(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) cohortId: string): Promise<BookingView> {
    return this.waitingList.join(user.id, cohortId);
  }

  @Post('cohorts/:id/applications')
  apply(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) cohortId: string, @Body(new ZodPipe(communityApplicationSchema)) body: z.output<typeof communityApplicationSchema>): Promise<BookingView> {
    return this.bookings.apply(user.id, cohortId, body);
  }

  @Get('bookings')
  list(@CurrentUser() user: AuthUser): Promise<BookingView[]> {
    return this.bookings.listForUser(user.id);
  }

  @Get('bookings/:id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<BookingView> {
    return this.bookings.getForUser(user.id, id);
  }

  @Post('bookings/:id/accept-terms')
  @HttpCode(HttpStatus.OK)
  acceptTerms(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(acceptTermsSchema)) body: z.output<typeof acceptTermsSchema>): Promise<BookingView> {
    return this.bookings.acceptTerms(user.id, id, body.termsVersion, body.plan);
  }

  @Post('bookings/:id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(cancelBookingSchema)) body: z.output<typeof cancelBookingSchema>): Promise<BookingView> {
    return this.bookings.cancelForUser(user.id, id, body.reason);
  }

  /** Asks staff to move the next payment date. */
  @Post('bookings/:id/time-requests')
  async askForTime(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(timeRequestSchema)) body: z.output<typeof timeRequestSchema>): Promise<BookingView> {
    await this.plans.requestTime(user.id, id, body);
    return this.bookings.getForUser(user.id, id);
  }

  /** Trips with a seat for someone who missed a payment. */
  @Get('bookings/:id/move-options')
  moveOptions(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<MoveOption[]> {
    return this.moves.options(user.id, id);
  }

  /** Confirms the new trip, or takes another. The answer is the booking that now holds the seat. */
  @Post('bookings/:id/move')
  @HttpCode(HttpStatus.OK)
  move(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(moveSchema)) body: z.output<typeof moveSchema>): Promise<BookingView> {
    return this.moves.choose(user.id, id, body);
  }

  /** Asks for a seat for a family member in the same cohort. */
  @Post('bookings/:id/family')
  async addFamily(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(addFamilySchema)) body: z.output<typeof addFamilySchema>): Promise<BookingView> {
    return this.bookings.getForUser(user.id, await this.family.add(user.id, id, body));
  }

  @Put('bookings/:id/keep-together')
  async keepTogether(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(keepTogetherSchema)) body: z.output<typeof keepTogetherSchema>): Promise<BookingView> {
    await this.family.setKeepTogether(user.id, id, body.keepTogether);
    return this.bookings.getForUser(user.id, id);
  }
}

const listQuery = z.object({ status: z.enum(APPLICATION_STATUSES).optional(), cohortId: z.uuid().optional() });

/** A-03: application review queue. */
@Roles(...STAFF)
@Controller('staff')
export class StaffBookingsController {
  constructor(
    private readonly applications: ApplicationsService,
    private readonly bookings: BookingsService,
    private readonly plans: PlansService,
  ) {}

  @Get('time-requests')
  timeRequests(): Promise<TimeRequestView[]> {
    return this.plans.timeRequests();
  }

  @Post('time-requests/:id/decision')
  @HttpCode(HttpStatus.OK)
  decideTime(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(timeDecisionSchema)) body: z.output<typeof timeDecisionSchema>): Promise<TimeRequestView> {
    return this.plans.decideTime(user.id, id, body.decision === 'APPROVE', body.note);
  }

  @Get('applications')
  list(@Query(new ZodPipe(listQuery)) q: z.output<typeof listQuery>): Promise<ApplicationReviewView[]> {
    return this.applications.list(q);
  }

  @Post('applications/:id/decision')
  @HttpCode(HttpStatus.OK)
  decide(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(applicationDecisionSchema)) body: z.output<typeof applicationDecisionSchema>): Promise<DecisionResult> {
    return this.applications.decide(user.id, id, body.decision, body.note);
  }

  @Get('cohorts/:id/bookings')
  cohortBookings(@Param('id', ParseUUIDPipe) id: string): Promise<CohortBookingRow[]> {
    return this.bookings.listForCohort(id);
  }
}
