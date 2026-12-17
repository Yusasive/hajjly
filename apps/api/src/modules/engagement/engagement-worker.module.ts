import { Module } from '@nestjs/common';
import { EngagementModule } from './engagement.module';
import { NotificationJobs } from './notification-jobs';

/** Engagement jobs that run in the worker process only (TRD 3.2). */
@Module({ imports: [EngagementModule], providers: [NotificationJobs], exports: [NotificationJobs] })
export class EngagementWorkerModule {}
