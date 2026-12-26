import { Module } from '@nestjs/common';
import { BookingTimers } from './booking-timers';
import { BookingModule } from './booking.module';
import { HoldSweeper } from './hold-sweeper';
import { PlanSweeper } from './plan-sweeper';

/** Booking jobs that run in the worker process only (TRD 3.2). */
@Module({
  imports: [BookingModule],
  providers: [BookingTimers, HoldSweeper, PlanSweeper],
  exports: [BookingTimers, HoldSweeper, PlanSweeper],
})
export class BookingWorkerModule {}
