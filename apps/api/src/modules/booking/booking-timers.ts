import { Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { Job, Queue, Worker } from 'bullmq';
import { APP_CONFIG, AppConfig } from '../../platform/config/config';
import { DomainEventHandlers } from '../../platform/outbox/domain-event-handlers';
import type { PublishedEvent } from '../../platform/outbox/outbox.service';
import { bullConnection, QUEUES } from '../../platform/queues/queues';
import { BookingsService } from './bookings.service';

/** TRD 6.4: reminders 24 hours and 2 hours before the hold ends. */
export const REMINDER_HOURS = [24, 2] as const;

type TimerJob = { kind: 'expire-hold'; bookingId: string } | { kind: 'hold-reminder'; bookingId: string; hoursLeft: number; holdExpiresAt: string };

/**
 * Layer one of hold expiry (TRD 6.2): a delayed job per hold. Scheduled from
 * the booking.held outbox event, so a crash between commit and scheduling
 * cannot lose it. HoldSweeper is layer two, and needs no Redis.
 */
@Injectable()
export class BookingTimers implements OnModuleInit, OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(BookingTimers.name);
  readonly queue: Queue<TimerJob>;
  private worker?: Worker<TimerJob>;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly events: DomainEventHandlers,
    private readonly bookings: BookingsService,
  ) {
    this.queue = new Queue<TimerJob>(QUEUES.BOOKING_TIMERS, {
      connection: bullConnection(config.REDIS_URL),
      defaultJobOptions: { attempts: 5, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: { age: 7 * 24 * 3600 }, removeOnFail: { age: 30 * 24 * 3600 } },
    });
  }

  onModuleInit(): void {
    this.events.on('booking.held', (e) => this.schedule(e));
  }

  onApplicationBootstrap(): void {
    if (process.env.BOOKING_TIMERS_AUTOSTART === 'false') return;
    this.worker = new Worker<TimerJob>(QUEUES.BOOKING_TIMERS, (job) => this.process(job), { connection: bullConnection(this.config.REDIS_URL), concurrency: 10 });
  }

  async onApplicationShutdown(): Promise<void> {
    await this.worker?.close();
    await this.queue.close();
  }

  /** Idempotent: job IDs include the hold's expiry, so redelivered events add nothing. */
  async schedule(event: PublishedEvent, now = Date.now()): Promise<void> {
    const { bookingId, holdExpiresAt } = event.payload as { bookingId: string; holdExpiresAt: string | null };
    if (!holdExpiresAt) return;
    const expiresAt = Date.parse(holdExpiresAt);
    const stamp = expiresAt.toString(36);

    await this.queue.add('expire-hold', { kind: 'expire-hold', bookingId }, { jobId: `expire-${bookingId}-${stamp}`, delay: Math.max(0, expiresAt - now) });
    for (const hours of REMINDER_HOURS) {
      const at = expiresAt - hours * 3_600_000;
      if (at <= now) continue; // hold shorter than this reminder window
      await this.queue.add('hold-reminder', { kind: 'hold-reminder', bookingId, hoursLeft: hours, holdExpiresAt }, { jobId: `remind-${bookingId}-${hours}h-${stamp}`, delay: at - now });
    }
  }

  /** Public for tests. Each branch re-checks state, so early, late or repeated jobs are harmless. */
  async process(job: Pick<Job<TimerJob>, 'data'>): Promise<void> {
    const data = job.data;
    if (data.kind === 'expire-hold') {
      const expired = await this.bookings.expireHold(data.bookingId);
      if (expired) this.logger.log({ bookingId: data.bookingId }, 'Hold expired');
    } else {
      await this.bookings.recordHoldReminder(data.bookingId, data.hoursLeft, data.holdExpiresAt);
    }
  }
}
