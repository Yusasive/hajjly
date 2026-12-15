import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  acceptTermsSchema,
  APPLICATION_STATUSES,
  applicationDecisionSchema,
  cancelBookingSchema,
  communityApplicationSchema,
  type ApplicationReviewView,
  type BookingView,
  type CohortBookingRow,
  type DecisionResult,
} from '@hajjly/shared';
import { z } from 'zod';
import { ZodPipe } from '../../platform/http/zod.pipe';
import { CurrentUser, Roles, STAFF, type AuthUser } from '../identity';
import { ApplicationsService } from './applications.service';
import { BookingsService } from './bookings.service';

/** T-05, T-06: traveller reservations, applications and bookings. */
@Roles('TRAVELLER')
@Controller()
export class TravellerBookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Post('cohorts/:id/reservations')
  reserve(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) cohortId: string): Promise<BookingView> {
    return this.bookings.reserve(user.id, cohortId);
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
    return this.bookings.acceptTerms(user.id, id, body.termsVersion);
  }

  @Post('bookings/:id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(cancelBookingSchema)) body: z.output<typeof cancelBookingSchema>): Promise<BookingView> {
    return this.bookings.cancelForUser(user.id, id, body.reason);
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
  ) {}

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
