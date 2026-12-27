import { Module } from '@nestjs/common';
import { BookingModule } from '../booking';
import { CatalogueModule } from '../catalogue';
import { IdentityModule } from '../identity';
import { AgentPortalController } from './agent-portal.controller';
import { AgentPortalService } from './agent-portal.service';
import { DocumentStateMachine } from './document.state-machine';
import { DocumentsService } from './documents.service';
import { DocumentViewController, OperatorFulfilmentController, StaffFulfilmentController, TravellerDocumentsController } from './fulfilment.controller';
import { StageStateMachine } from './stage.state-machine';
import { NeedsService } from './needs.service';
import { OperatorPortalController } from './operator-portal.controller';
import { OperatorPortalService } from './operator-portal.service';
import { OperatorNeedsController, StaffTripController, TravellerTripController } from './trip.controller';
import { TripService } from './trip.service';
import { TrackingService } from './tracking.service';
import { TravellerUrgentController, UrgentCasesController } from './urgent.controller';
import { UrgentService } from './urgent.service';

/** Fulfilment context: documents and stage tracking (Architecture 5, 6.1). */
@Module({
  imports: [BookingModule, CatalogueModule, IdentityModule],
  controllers: [TravellerDocumentsController, DocumentViewController, StaffFulfilmentController, OperatorFulfilmentController, OperatorPortalController, AgentPortalController, TravellerTripController, StaffTripController, OperatorNeedsController, TravellerUrgentController, UrgentCasesController],
  providers: [DocumentStateMachine, StageStateMachine, DocumentsService, NeedsService, TripService, TrackingService, UrgentService, OperatorPortalService, AgentPortalService],
  exports: [NeedsService, DocumentsService, TrackingService],
})
export class FulfilmentModule {}
