import { Module } from '@nestjs/common';
import { CatalogueModule } from '../catalogue';
import { IdentityModule } from '../identity';
import { ApplicationStateMachine } from './application.state-machine';
import { ApplicationsService } from './applications.service';
import { BookingStateMachine } from './booking.state-machine';
import { StaffBookingsController, TravellerBookingsController } from './bookings.controller';
import { BookingsService } from './bookings.service';
import { FamilyService } from './family.service';
import { MovesService } from './moves.service';
import { PlansService } from './plans.service';

@Module({
  imports: [CatalogueModule, IdentityModule],
  controllers: [TravellerBookingsController, StaffBookingsController],
  providers: [BookingStateMachine, ApplicationStateMachine, PlansService, BookingsService, MovesService, FamilyService, ApplicationsService],
  exports: [FamilyService, BookingsService, PlansService, MovesService],
})
export class BookingModule {}
