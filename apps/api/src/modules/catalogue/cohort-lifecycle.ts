import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { CohortsService } from './cohorts/cohorts.service';

/** Worker-side: runs the automatic cohort moves (TRD 5.2) every 15 minutes. */
@Injectable()
export class CohortLifecycle implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(CohortLifecycle.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(private readonly cohorts: CohortsService) {}

  onApplicationBootstrap(): void {
    if (process.env.COHORT_LIFECYCLE_AUTOSTART === 'false') return;
    this.timer = setInterval(() => void this.run(), Number(process.env.COHORT_LIFECYCLE_INTERVAL_MS ?? 15 * 60_000));
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async run(now = new Date()): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const r = await this.cohorts.runLifecycle(now);
      if (r.confirmed + r.cancelled + r.departed + r.completed > 0) this.logger.log(r, 'Cohort lifecycle moves');
      if (r.cancelled > 0) this.logger.warn({ alert: 'cohort_cancelled_minimum', cancelled: r.cancelled }, 'Cohorts cancelled for missing their minimum size');
    } catch (err) {
      this.logger.error({ alert: 'cohort_lifecycle_failed', err: String(err) }, 'Cohort lifecycle run failed');
    } finally {
      this.running = false;
    }
  }
}
