import { Module } from '@nestjs/common';
import { DocumentJobs } from './document-jobs';
import { FulfilmentModule } from './fulfilment.module';

/** Fulfilment jobs that run in the worker process only (TRD 3.2). */
@Module({ imports: [FulfilmentModule], providers: [DocumentJobs], exports: [DocumentJobs] })
export class FulfilmentWorkerModule {}
