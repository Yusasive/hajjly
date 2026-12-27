import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  assignRoomSchema,
  cancellationTaskSchema,
  checkpointToggleSchema,
  createBroadcastSchema,
  createRoomSchema,
  improvementNoteSchema,
  uuid,
  type OperatorBroadcastView,
  type OperatorCancelledView,
  type OperatorCohortNeedRow,
  type OperatorHomeView,
  type OperatorReadinessView,
  type OperatorReviewsView,
  type OperatorRoomsView,
  type OperatorTravellerRow,
  type OperatorTripDayView,
} from '@hajjly/shared';
import { z } from 'zod';
import { ZodPipe } from '../../platform/http/zod.pipe';
import { CurrentUser, Roles, type AuthUser } from '../identity';
import { OperatorPortalService } from './operator-portal.service';

const travellersQuery = z.object({ cohortId: uuid.optional() });

@Roles('OPERATOR')
@Controller('operator')
export class OperatorPortalController {
  constructor(private readonly portal: OperatorPortalService) {}

  @Get('home')
  home(@CurrentUser() user: AuthUser): Promise<OperatorHomeView> {
    return this.portal.home(user);
  }

  @Get('travellers')
  travellers(@CurrentUser() user: AuthUser, @Query(new ZodPipe(travellersQuery)) q: z.output<typeof travellersQuery>): Promise<OperatorTravellerRow[]> {
    return this.portal.travellers(user, q.cohortId);
  }

  @Get('cohorts/:id/readiness')
  readiness(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<OperatorReadinessView> {
    return this.portal.readiness(user, id);
  }

  @Get('cohorts/:id/rooms')
  rooms(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<OperatorRoomsView> {
    return this.portal.rooms(user, id);
  }

  @Post('cohorts/:id/rooms')
  createRoom(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(createRoomSchema)) body: z.output<typeof createRoomSchema>): Promise<OperatorRoomsView> {
    return this.portal.createRoom(user, id, body);
  }

  @Post('cohorts/:id/rooms/assign')
  @HttpCode(HttpStatus.OK)
  assignRoom(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(assignRoomSchema)) body: z.output<typeof assignRoomSchema>): Promise<OperatorRoomsView> {
    return this.portal.assignRoom(user, id, body.bookingId, body.roomId);
  }

  @Get('cohorts/:id/needs')
  needs(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<OperatorCohortNeedRow[]> {
    return this.portal.cohortNeeds(user, id);
  }

  @Get('cohorts/:id/broadcasts')
  broadcasts(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<OperatorBroadcastView[]> {
    return this.portal.broadcasts(user, id);
  }

  @Post('cohorts/:id/broadcasts')
  sendBroadcast(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(createBroadcastSchema)) body: z.output<typeof createBroadcastSchema>): Promise<OperatorBroadcastView> {
    return this.portal.sendBroadcast(user, id, body);
  }

  @Get('cohorts/:id/trip-day')
  tripDay(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<OperatorTripDayView> {
    return this.portal.tripDay(user, id);
  }

  @Post('cohorts/:id/checkpoints')
  @HttpCode(HttpStatus.OK)
  toggleCheckpoint(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(checkpointToggleSchema)) body: z.output<typeof checkpointToggleSchema>): Promise<OperatorTripDayView> {
    return this.portal.toggleCheckpoint(user, id, body);
  }

  @Get('cohorts/:id/cancelled')
  cancelled(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<OperatorCancelledView> {
    return this.portal.cancelled(user, id);
  }

  @Post('cohorts/:id/cancellation-tasks')
  @HttpCode(HttpStatus.OK)
  setCancellationTask(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(cancellationTaskSchema)) body: z.output<typeof cancellationTaskSchema>,
  ): Promise<OperatorCancelledView> {
    return this.portal.setCancellationTask(user, id, body);
  }

  @Get('cohorts/:id/reviews')
  reviews(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<OperatorReviewsView> {
    return this.portal.reviews(user, id);
  }

  @Put('cohorts/:id/reviews/note')
  setImprovementNote(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(improvementNoteSchema)) body: z.output<typeof improvementNoteSchema>,
  ): Promise<OperatorReviewsView> {
    return this.portal.setImprovementNote(user, id, body.note);
  }
}
