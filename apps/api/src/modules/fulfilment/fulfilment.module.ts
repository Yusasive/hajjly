import { Module } from '@nestjs/common';
import { BookingModule } from '../booking';
import { CatalogueModule } from '../catalogue';
import { IdentityModule } from '../identity';
import { DocumentStateMachine } from './document.state-machine';
import { DocumentsService } from './documents.service';
import { DocumentViewController, OperatorFulfilmentController, StaffFulfilmentController, TravellerDocumentsController } from './fulfilment.controller';
import { StageStateMachine } from './stage.state-machine';
import { TrackingService } from './tracking.service';

/** Fulfilment context: documents and stage tracking (Architecture 5, 6.1). */
@Module({
  imports: [BookingModule, CatalogueModule, IdentityModule],
  controllers: [TravellerDocumentsController, DocumentViewController, StaffFulfilmentController, OperatorFulfilmentController],
  providers: [DocumentStateMachine, StageStateMachine, DocumentsService, TrackingService],
  exports: [DocumentsService, TrackingService],
})
export class FulfilmentModule {}
