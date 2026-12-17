import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { lagosYesterday, ReconciliationService } from './reconciliation.service';

/** Worker-side: after 02:00 Lagos time, reconciles yesterday once (TRD 7.7). Checks every 15 minutes. */
@Injectable()
export class ReconciliationJob implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(ReconciliationJob.name);
  private timer?: NodeJS.Timeout;
  private running = false;
  private lastDone?: string;

  constructor(private readonly reconciliation: ReconciliationService) {}

  onApplicationBootstrap(): void {
    if (process.env.RECONCILIATION_AUTOSTART === 'false') return;
    this.timer = setInterval(() => void this.tick(), 15 * 60_000);
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async tick(now = new Date()): Promise<void> {
    const lagosHour = (now.getUTCHours() + 1) % 24;
    const day = lagosYesterday(now);
    if (lagosHour < 2 || this.running || this.lastDone === day) return;
    this.running = true;
    try {
      const run = await this.reconciliation.run(day, now);
      if (run.status === 'COMPLETED') this.lastDone = day;
    } catch (err) {
      this.logger.error({ alert: 'RECONCILIATION_FAILED', day, err: String(err) }, 'Nightly reconciliation failed');
    } finally {
      this.running = false;
    }
  }
}
