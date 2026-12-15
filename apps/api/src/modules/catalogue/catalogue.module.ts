import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity';
import { CohortSeats } from './cohorts/cohort-seats.state-machine';
import { CohortStateMachine } from './cohorts/cohort.state-machine';
import { OperatorCohortsController, PublicCohortsController, StaffCohortsController } from './cohorts/cohorts.controller';
import { CohortsService } from './cohorts/cohorts.service';
import { OperatorStateMachine } from './operators/operator.state-machine';
import { OperatorsService } from './operators/operators.service';
import { StaffBanksController, StaffOperatorsController } from './operators/staff-operators.controller';
import { OperatorPackagesController, StaffPackagesController } from './packages/packages.controller';
import { PackagesService } from './packages/packages.service';

@Module({
  imports: [IdentityModule],
  controllers: [PublicCohortsController, OperatorCohortsController, StaffCohortsController, StaffOperatorsController, StaffBanksController, OperatorPackagesController, StaffPackagesController],
  providers: [OperatorsService, OperatorStateMachine, PackagesService, CohortsService, CohortStateMachine, CohortSeats],
  exports: [CohortsService, CohortSeats],
})
export class CatalogueModule {}
