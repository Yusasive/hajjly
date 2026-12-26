import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { lagosDate } from './dates';
import { MovesService } from './moves.service';
import { PlansService } from './plans.service';

/** Reminders are only sent at a decent hour in Lagos. */
const DAY_STARTS = 8;
const DAY_ENDS = 20;

/** Every 15 minutes, from Postgres alone: payment reminders, then seats whose payment date has passed. */
@Injectable()
export class PlanSweeper implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(PlanSweeper.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly plans: PlansService,
    private readonly moves: MovesService,
  ) {}

  onApplicationBootstrap(): void {
    if (process.env.PLAN_SWEEPER_AUTOSTART === 'false') return;
    const every = Number(process.env.PLAN_SWEEP_INTERVAL_MS ?? 15 * 60_000);
    this.timer = setInterval(() => void this.sweepOnce().catch((err) => this.logger.error({ err: String(err) }, 'Payment plan sweep failed')), every);
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Public for tests. */
  async sweepOnce(now = new Date()): Promise<{ reminded: number; moved: number }> {
    if (this.running) return { reminded: 0, moved: 0 };
    this.running = true;
    try {
      const hour = new Date(now.getTime() + 3_600_000).getUTCHours();
      const reminded = hour >= DAY_STARTS && hour < DAY_ENDS ? await this.plans.remind(now) : 0;
      const moved = await this.moves.moveOverdue(now);
      const confirmed = await this.moves.confirmSettled(now);
      if (reminded || moved || confirmed) this.logger.log({ date: lagosDate(now), reminded, moved, confirmed }, 'Payment plans checked');
      return { reminded, moved };
    } finally {
      this.running = false;
    }
  }
}
