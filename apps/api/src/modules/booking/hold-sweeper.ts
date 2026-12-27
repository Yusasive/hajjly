import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { BookingsService } from './bookings.service';
import { WaitingListService } from './waiting-list.service';

const BATCH = 200;
/** Architecture 15: more than this many overdue holds in one run means delayed jobs are failing. */
export const SWEEP_ALERT_THRESHOLD = 10;

/**
 * Layer two of hold expiry (TRD 6.2): every 5 minutes, expire any HELD booking
 * past its expiry. Uses only Postgres, so holds still expire if Redis loses
 * its jobs or is down. Seats that come free then go to the waiting list.
 */
@Injectable()
export class HoldSweeper implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(HoldSweeper.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly bookings: BookingsService,
    private readonly waitingList: WaitingListService,
  ) {}

  onApplicationBootstrap(): void {
    if (process.env.HOLD_SWEEPER_AUTOSTART === 'false') return;
    const every = Number(process.env.HOLD_SWEEP_INTERVAL_MS ?? 5 * 60_000);
    this.timer = setInterval(() => void this.sweepOnce().catch((err) => this.logger.error({ err }, 'Hold sweep failed')), every);
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Returns how many holds it expired. Overlapping runs are skipped. */
  async sweepOnce(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      let expired = 0;
      for (;;) {
        const ids = await this.bookings.overdueHolds(BATCH);
        for (const id of ids) if (await this.bookings.expireHold(id)) expired++;
        if (ids.length < BATCH) break;
      }
      if (expired > SWEEP_ALERT_THRESHOLD) {
        this.logger.warn({ expired, alert: 'HOLD_SWEEPER_BACKLOG' }, 'Sweeper expired many holds: delayed expiry jobs may be failing');
      } else if (expired) {
        this.logger.log({ expired }, 'Sweeper expired overdue holds');
      }
      const { offered, closed } = await this.waitingList.sweep();
      if (offered || closed) this.logger.log({ offered, closed }, 'Waiting lists checked');
      return expired;
    } finally {
      this.running = false;
    }
  }
}
