// Public API of the Catalogue context (operators, packages, cohorts).
export { CatalogueModule } from './catalogue.module';
export { CohortsService } from './cohorts/cohorts.service';
export { COHORT_TRANSITIONS } from './cohorts/cohort.state-machine';
export { CohortSeats, type ClaimedSeat } from './cohorts/cohort-seats.state-machine';
export { scopeOf, type Scope } from './scope';
