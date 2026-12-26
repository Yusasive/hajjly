import { Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { Job, Queue, Worker } from 'bullmq';
import { APP_CONFIG, AppConfig } from '../../platform/config/config';
import { DomainEventHandlers } from '../../platform/outbox/domain-event-handlers';
import { bullConnection, QUEUES } from '../../platform/queues/queues';
import { DocumentsService } from './documents.service';
import { NeedsService } from './needs.service';

type ScanJob = { documentId: string };

export const SCAN_ATTEMPTS = 3;

/**
 * Worker-side document jobs (Architecture 8):
 * - documents.scan on document.received: 3 attempts, then NEEDS_FIXING and an alert
 * - daily retention: schedule deletion for completed cohorts, then purge
 */
@Injectable()
export class DocumentJobs implements OnModuleInit, OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(DocumentJobs.name);
  readonly queue: Queue<ScanJob>;
  private worker?: Worker<ScanJob>;
  private retentionTimer?: NodeJS.Timeout;
  private firstRun?: NodeJS.Timeout;
  private retentionRunning = false;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly documents: DocumentsService,
    private readonly needs: NeedsService,
    private readonly events: DomainEventHandlers,
  ) {
    this.queue = new Queue<ScanJob>(QUEUES.DOCUMENT_SCANS, {
      connection: bullConnection(config.REDIS_URL),
      defaultJobOptions: { attempts: SCAN_ATTEMPTS, backoff: { type: 'exponential', delay: 10_000 }, removeOnComplete: { age: 7 * 24 * 3600 }, removeOnFail: { age: 30 * 24 * 3600 } },
    });
  }

  onModuleInit(): void {
    // Job ID per document: a redelivered event adds nothing.
    this.events.on('document.received', async (e) => {
      const { documentId } = e.payload as { documentId: string };
      await this.queue.add('scan', { documentId }, { jobId: `scan-${documentId}` });
    });
    this.events.on('booking.moved', async (e) => {
      const { fromBookingId } = e.payload as { fromBookingId: string };
      await this.documents.followMove(fromBookingId, e.aggregateId);
      await this.needs.followMove(fromBookingId, e.aggregateId);
    });
    this.events.on('cohort.completed', async (e) => {
      await this.documents.scheduleDeletion(e.aggregateId);
    });
  }

  onApplicationBootstrap(): void {
    if (process.env.DOCUMENT_JOBS_AUTOSTART === 'false') return;
    this.worker = new Worker<ScanJob>(QUEUES.DOCUMENT_SCANS, (job) => this.process(job), { connection: bullConnection(this.config.REDIS_URL), concurrency: 3 });
    this.worker.on('failed', (job, err) => {
      if (job && job.attemptsMade >= (job.opts.attempts ?? SCAN_ATTEMPTS)) void this.documents.scanGaveUp(job.data.documentId, String(err)).catch(() => undefined);
    });
    const every = Number(process.env.RETENTION_INTERVAL_MS ?? 24 * 3_600_000);
    this.firstRun = setTimeout(() => void this.runRetention(), Math.min(every, 10 * 60_000));
    this.retentionTimer = setInterval(() => void this.runRetention(), every);
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.firstRun) clearTimeout(this.firstRun);
    if (this.retentionTimer) clearInterval(this.retentionTimer);
    await this.worker?.close();
    await this.queue.close();
  }

  /** Public for tests. */
  async process(job: Pick<Job<ScanJob>, 'data'>): Promise<string> {
    const outcome = await this.documents.scan(job.data.documentId);
    this.logger.log({ documentId: job.data.documentId, outcome }, 'Document scanned');
    return outcome;
  }

  async runRetention(now = new Date()): Promise<void> {
    if (this.retentionRunning) return;
    this.retentionRunning = true;
    try {
      const marked = await this.documents.scheduleDeletion();
      const r = await this.documents.purge(now);
      const personal = await this.needs.purge(now);
      this.logger.log({ marked, personal, ...r }, 'Document retention run');
    } catch (err) {
      this.logger.error({ alert: 'document_retention_failed', err: String(err) }, 'Document retention failed');
    } finally {
      this.retentionRunning = false;
    }
  }
}
