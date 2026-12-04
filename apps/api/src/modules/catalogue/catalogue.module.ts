import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity';
import { CohortStateMachine } from './cohorts/cohort.state-machine';
import { OperatorCohortsController, PublicCohortsController, StaffCohortsController } from './cohorts/cohorts.controller';
import { CohortsService } from './cohorts/cohorts.service';
import { OperatorStateMachine } from './operators/operator.state-machine';
import { OperatorsService } from './operators/operators.service';
import { StaffOperatorsController } from './operators/staff-operators.controller';
import { OperatorPackagesController, StaffPackagesController } from './packages/packages.controller';
import { PackagesService } from './packages/packages.service';

@Module({
  imports: [IdentityModule],
  controllers: [PublicCohortsController, OperatorCohortsController, StaffCohortsController, StaffOperatorsController, OperatorPackagesController, StaffPackagesController],
  providers: [OperatorsService, OperatorStateMachine, PackagesService, CohortsService, CohortStateMachine],
  exports: [CohortsService],
})
export class CatalogueModule {}
