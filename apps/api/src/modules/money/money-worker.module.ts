import { Module } from '@nestjs/common';
import { MoneyModule } from './money.module';
import { MoneyWorker } from './money-worker';

@Module({ imports: [MoneyModule], providers: [MoneyWorker], exports: [MoneyWorker] })
export class MoneyWorkerModule {}
