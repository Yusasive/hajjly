import { Module } from '@nestjs/common';
import { CatalogueModule } from '../catalogue';
import { IdentityModule } from '../identity';
import { ApplicationStateMachine } from './application.state-machine';
import { ApplicationsService } from './applications.service';
import { BookingStateMachine } from './booking.state-machine';
import { StaffBookingsController, TravellerBookingsController } from './bookings.controller';
import { BookingsService } from './bookings.service';

@Module({
  imports: [CatalogueModule, IdentityModule],
  controllers: [TravellerBookingsController, StaffBookingsController],
  providers: [BookingStateMachine, ApplicationStateMachine, BookingsService, ApplicationsService],
  exports: [BookingsService],
})
export class BookingModule {}
