import { Module } from '@nestjs/common';
import { CatalogueModule } from './catalogue.module';
import { CohortLifecycle } from './cohort-lifecycle';

/** Catalogue jobs that run in the worker process only (TRD 3.2). */
@Module({ imports: [CatalogueModule], providers: [CohortLifecycle], exports: [CohortLifecycle] })
export class CatalogueWorkerModule {}
