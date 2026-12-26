import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { groupChoiceSchema, helloSchema, needsReplySchema, needsSchema, packingSchema, type GroupView, type HelloView, type NeedsView, type PassportView, type TravellerDocumentsView, type TripView } from '@hajjly/shared';
import type { z } from 'zod';
import { ZodPipe } from '../../platform/http/zod.pipe';
import { CurrentUser, Roles, STAFF, type AuthUser } from '../identity';
import { DocumentsService } from './documents.service';
import { NeedsService } from './needs.service';
import { TripService } from './trip.service';

@Roles('TRAVELLER')
@Controller()
export class TravellerTripController {
  constructor(
    private readonly trips: TripService,
    private readonly needs: NeedsService,
    private readonly documents: DocumentsService,
  ) {}

  @Get('bookings/:id/trip')
  trip(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<TripView> {
    return this.trips.trip(user.id, id);
  }

  @Put('bookings/:id/packing')
  packing(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(packingSchema)) body: z.output<typeof packingSchema>): Promise<TripView> {
    return this.trips.setPacking(user.id, id, body.items);
  }

  @Get('bookings/:id/group')
  group(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<GroupView> {
    return this.trips.group(user.id, id);
  }

  @Put('bookings/:id/group')
  joinGroup(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(groupChoiceSchema)) body: z.output<typeof groupChoiceSchema>): Promise<GroupView> {
    return this.trips.chooseGroup(user.id, id, body.group);
  }

  @Delete('bookings/:id/group')
  leaveGroup(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<GroupView> {
    return this.trips.chooseGroup(user.id, id, null);
  }

  @Put('bookings/:id/hello')
  hello(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(helloSchema)) body: z.output<typeof helloSchema>): Promise<GroupView> {
    return this.trips.sayHello(user.id, id, body.body);
  }

  @Delete('bookings/:id/hello')
  takeHelloDown(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<GroupView> {
    return this.trips.takeHelloDown(user.id, id);
  }

  @Get('bookings/:id/needs')
  getNeeds(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<NeedsView> {
    return this.needs.forTraveller(user.id, id);
  }

  @Put('bookings/:id/needs')
  saveNeeds(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(needsSchema)) body: z.output<typeof needsSchema>): Promise<NeedsView> {
    return this.needs.save(user.id, id, body);
  }

  @Delete('bookings/:id/needs')
  @HttpCode(HttpStatus.NO_CONTENT)
  takeNeedsBack(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.needs.takeBack(user.id, id);
  }

  /** After a refused visa: opens the papers again, so new ones can go to the operator. */
  @Post('bookings/:id/visa-retry')
  @HttpCode(HttpStatus.OK)
  retryVisa(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<TravellerDocumentsView> {
    return this.documents.retryVisa(user.id, id);
  }

  @Get('me/passport')
  async passport(@CurrentUser() user: AuthUser): Promise<{ passport: PassportView | null }> {
    return { passport: await this.documents.passportOf(user.id) };
  }
}

@Roles(...STAFF)
@Controller('staff')
export class StaffTripController {
  constructor(
    private readonly trips: TripService,
    private readonly needs: NeedsService,
  ) {}

  @Get('bookings/:id/needs')
  getNeeds(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<NeedsView> {
    return this.needs.forViewer(user, id);
  }

  @Post('bookings/:id/needs-reply')
  @HttpCode(HttpStatus.OK)
  reply(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(needsReplySchema)) body: z.output<typeof needsReplySchema>): Promise<NeedsView> {
    return this.needs.reply(user, id, body);
  }

  @Get('cohorts/:id/hellos')
  hellos(@Param('id', ParseUUIDPipe) id: string): Promise<HelloView[]> {
    return this.trips.staffHellos(id);
  }

  @Delete('hellos/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeHello(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.trips.removeHello(id);
  }
}

@Roles('OPERATOR')
@Controller('operator')
export class OperatorNeedsController {
  constructor(private readonly needs: NeedsService) {}

  @Get('bookings/:id/needs')
  getNeeds(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<NeedsView> {
    return this.needs.forViewer(user, id);
  }

  @Post('bookings/:id/needs-reply')
  @HttpCode(HttpStatus.OK)
  reply(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(needsReplySchema)) body: z.output<typeof needsReplySchema>): Promise<NeedsView> {
    return this.needs.reply(user, id, body);
  }
}
