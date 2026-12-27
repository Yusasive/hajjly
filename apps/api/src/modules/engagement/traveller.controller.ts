import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { activityQuery, operatorActivityQuerySchema, reviewSharingSchema, tripFeedbackSchema, type ActivityPage, type OperatorActivityPage, type TripFeedbackState, type TripFeedbackView } from '@hajjly/shared';
import type { z } from 'zod';
import { ZodPipe } from '../../platform/http/zod.pipe';
import { CurrentUser, Roles, STAFF, type AuthUser } from '../identity';
import { ActivityService } from './activity.service';
import { FeedbackService } from './feedback.service';

/** Everything that has happened on the traveller's account, by them or by us. */
@Roles('TRAVELLER')
@Controller('me/activity')
export class ActivityController {
  constructor(private readonly activity: ActivityService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query(new ZodPipe(activityQuery)) q: z.output<typeof activityQuery>): Promise<ActivityPage> {
    return this.activity.forTraveller(user.id, q);
  }
}

@Roles('TRAVELLER')
@Controller('bookings/:id/feedback')
export class TripFeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  @Get()
  state(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<TripFeedbackState> {
    return this.feedback.state(user.id, id);
  }

  @Post()
  give(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(tripFeedbackSchema)) body: z.output<typeof tripFeedbackSchema>): Promise<TripFeedbackState> {
    return this.feedback.give(user.id, id, body);
  }

  @Patch()
  share(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(reviewSharingSchema)) body: z.output<typeof reviewSharingSchema>): Promise<TripFeedbackState> {
    return this.feedback.share(user.id, id, body.mayShare);
  }
}

@Roles(...STAFF)
@Controller('staff/feedback')
export class StaffFeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  @Get()
  list(): Promise<TripFeedbackView[]> {
    return this.feedback.list();
  }
}

@Roles('OPERATOR')
@Controller('operator/activity')
export class OperatorActivityController {
  constructor(private readonly activity: ActivityService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query(new ZodPipe(operatorActivityQuerySchema)) q: z.output<typeof operatorActivityQuerySchema>): Promise<OperatorActivityPage> {
    if (!user.operatorId) return Promise.resolve({ entries: [], next: null });
    return this.activity.forOperator(user.operatorId, q);
  }
}
