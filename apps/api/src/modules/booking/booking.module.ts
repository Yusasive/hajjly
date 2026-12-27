import { Module } from '@nestjs/common';
import { CatalogueModule } from '../catalogue';
import { IdentityModule } from '../identity';
import { ApplicationStateMachine } from './application.state-machine';
import { ApplicationsService } from './applications.service';
import { BookingStateMachine } from './booking.state-machine';
import { SiteStatusController, StaffNoticesController } from './notices.controller';
import { PausesService } from './pauses.service';
import { WaitingListService } from './waiting-list.service';
import { StaffBookingsController, TravellerBookingsController } from './bookings.controller';
import { BookingsService } from './bookings.service';
import { FamilyService } from './family.service';
import { MovesService } from './moves.service';
import { PlansService } from './plans.service';

@Module({
  imports: [CatalogueModule, IdentityModule],
  controllers: [TravellerBookingsController, StaffBookingsController, SiteStatusController, StaffNoticesController],
  providers: [BookingStateMachine, ApplicationStateMachine, PausesService, PlansService, BookingsService, MovesService, FamilyService, ApplicationsService, WaitingListService],
  exports: [PausesService, WaitingListService, FamilyService, BookingsService, PlansService, MovesService],
})
export class BookingModule {}
