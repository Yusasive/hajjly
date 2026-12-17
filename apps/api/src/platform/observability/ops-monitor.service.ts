import { Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { Queue } from 'bullmq';
import { APP_CONFIG, AppConfig } from '../config/config';
import { PrismaService } from '../prisma/prisma.service';
import { bullConnection, QUEUES } from '../queues/queues';

export const OUTBOX_LAG_THRESHOLD_MS = 2 * 60_000;
export const QUEUE_BACKLOG_THRESHOLD = 50;
export const RECONCILIATION_OVERDUE_MS = 48 * 3600_000;
export const NOTIFICATION_FAILURE_RATE_THRESHOLD = 0.05;
export const NOTIFICATION_MIN_SAMPLE = 10;
export const NOTIFICATION_WINDOW_MS = 60 * 60_000;

export interface OpsCheckResult {
  outboxLagMs: number;
  maxQueueDepth: number;
  backloggedQueues: Array<{ queue: string; depth: number }>;
  overdueReconciliationItems: number;
  failingNotificationChannels: Array<{ channel: string; failed: number; total: number; rate: number }>;
  alerts: string[];
}

/**
 * TRD Section 15 observability monitor running in the worker process.
 * Periodically inspects Postgres and BullMQ queues and logs structured `alert`
 * fields matched by CloudWatch Log Metric Filters (infra/terraform/modules/platform/monitoring.tf).
 */
@Injectable()
export class OpsMonitorService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(OpsMonitorService.name);
  private readonly queues: Array<{ name: string; queue: Queue }>;
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly prisma: PrismaService,
  ) {
    const connection = bullConnection(config.REDIS_URL);
    this.queues = Object.values(QUEUES).map((name) => ({ name, queue: new Queue(name, { connection }) }));
  }

  onApplicationBootstrap(): void {
    if (process.env.OPS_MONITOR_AUTOSTART === 'false') return;
    const every = Number(process.env.OPS_MONITOR_INTERVAL_MS ?? 60_000);
    this.timer = setInterval(() => void this.checkOnce().catch((err) => this.logger.error({ err: String(err) }, 'Ops monitor run failed')), every);
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await Promise.all(this.queues.map(({ queue }) => queue.close().catch(() => undefined)));
  }

  async checkOnce(now = new Date()): Promise<OpsCheckResult> {
    if (this.running) {
      return { outboxLagMs: 0, maxQueueDepth: 0, backloggedQueues: [], overdueReconciliationItems: 0, failingNotificationChannels: [], alerts: [] };
    }
    this.running = true;
    try {
      const alerts: string[] = [];

      // 1. Oldest unpublished OutboxEvent > 2 minutes (TRD 15)
      const oldestOutbox = await this.prisma.outboxEvent.findFirst({
        where: { publishedAt: null },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      });
      const outboxLagMs = oldestOutbox ? Math.max(0, now.getTime() - oldestOutbox.createdAt.getTime()) : 0;
      if (outboxLagMs > OUTBOX_LAG_THRESHOLD_MS) {
        alerts.push('OUTBOX_LAG');
        this.logger.warn({ alert: 'OUTBOX_LAG', lagSeconds: Math.round(outboxLagMs / 1000) }, 'Oldest unpublished outbox event exceeds 2 minutes');
      }

      // 2. BullMQ queue backlog > 50 jobs (TRD 15)
      const backloggedQueues: Array<{ queue: string; depth: number }> = [];
      let maxQueueDepth = 0;
      for (const { name, queue } of this.queues) {
        const counts = await queue.getJobCounts('wait', 'active');
        const depth = (counts.wait ?? 0) + (counts.active ?? 0);
        if (depth > maxQueueDepth) maxQueueDepth = depth;
        if (depth > QUEUE_BACKLOG_THRESHOLD) backloggedQueues.push({ queue: name, depth });
      }
      if (backloggedQueues.length > 0) {
        alerts.push('QUEUE_BACKLOG');
        this.logger.warn({ alert: 'QUEUE_BACKLOG', backloggedQueues }, 'BullMQ queue backlog exceeds 50 jobs');
      }

      // 3. Open ReconciliationItem not MATCHED after 48 hours (TRD 15)
      const cutoff48h = new Date(now.getTime() - RECONCILIATION_OVERDUE_MS);
      const overdueReconciliationItems = await this.prisma.reconciliationItem.count({
        where: { result: { not: 'MATCHED' }, resolvedAt: null, createdAt: { lt: cutoff48h } },
      });
      if (overdueReconciliationItems > 0) {
        alerts.push('RECONCILIATION_OVERDUE');
        this.logger.warn({ alert: 'RECONCILIATION_OVERDUE', count: overdueReconciliationItems }, 'Unresolved reconciliation items older than 48 hours');
      }

      // 4. Notification failure rate > 5% per channel in the last hour (TRD 15)
      const notifSince = new Date(now.getTime() - NOTIFICATION_WINDOW_MS);
      const grouped = await this.prisma.notification.groupBy({
        by: ['channel', 'status'],
        where: { createdAt: { gte: notifSince }, status: { in: ['SENT', 'DELIVERED', 'FAILED'] } },
        _count: { _all: true },
      });
      const byChannel = new Map<string, { failed: number; total: number }>();
      for (const row of grouped) {
        const entry = byChannel.get(row.channel) ?? { failed: 0, total: 0 };
        entry.total += row._count._all;
        if (row.status === 'FAILED') entry.failed += row._count._all;
        byChannel.set(row.channel, entry);
      }
      const failingNotificationChannels: Array<{ channel: string; failed: number; total: number; rate: number }> = [];
      for (const [channel, { failed, total }] of byChannel.entries()) {
        const rate = total > 0 ? failed / total : 0;
        if (total >= NOTIFICATION_MIN_SAMPLE && rate > NOTIFICATION_FAILURE_RATE_THRESHOLD) {
          failingNotificationChannels.push({ channel, failed, total, rate: Number(rate.toFixed(4)) });
        }
      }
      if (failingNotificationChannels.length > 0) {
        alerts.push('NOTIFICATION_FAILURE_RATE');
        this.logger.warn({ alert: 'NOTIFICATION_FAILURE_RATE', channels: failingNotificationChannels }, 'Notification failure rate exceeds 5%');
      }

      return { outboxLagMs, maxQueueDepth, backloggedQueues, overdueReconciliationItems, failingNotificationChannels, alerts };
    } finally {
      this.running = false;
    }
  }
}
