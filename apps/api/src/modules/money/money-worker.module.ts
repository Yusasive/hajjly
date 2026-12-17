import { Module } from '@nestjs/common';
import { MoneyModule } from './money.module';
import { MoneyWorker } from './money-worker';
import { ReconciliationJob } from './reconciliation-job';
import { RefundJobs } from './refund-jobs';

@Module({ imports: [MoneyModule], providers: [MoneyWorker, RefundJobs, ReconciliationJob], exports: [MoneyWorker, RefundJobs, ReconciliationJob] })
export class MoneyWorkerModule {}
