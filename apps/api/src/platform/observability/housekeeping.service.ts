import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

const RETENTION_MS = 30 * 86_400_000;

/**
 * S1 Data Hygiene: periodically prunes expired IdempotencyKey rows and
 * RefreshToken rows that have been expired or revoked for > 30 days.
 */
@Injectable()
export class HousekeepingService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(HousekeepingService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(private readonly prisma: PrismaService) {}

  onApplicationBootstrap(): void {
    if (process.env.HOUSEKEEPING_AUTOSTART === 'false') return;
    const every = Number(process.env.HOUSEKEEPING_INTERVAL_MS ?? 6 * 3600_000);
    this.timer = setInterval(() => void this.pruneOnce().catch((err) => this.logger.error({ err: String(err) }, 'Housekeeping failed')), every);
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async pruneOnce(now = new Date()): Promise<{ idempotencyKeys: number; refreshTokens: number }> {
    if (this.running) return { idempotencyKeys: 0, refreshTokens: 0 };
    this.running = true;
    try {
      const cutoff = new Date(now.getTime() - RETENTION_MS);
      const [keys, tokens] = await Promise.all([
        this.prisma.idempotencyKey.deleteMany({ where: { expiresAt: { lt: now } } }),
        this.prisma.refreshToken.deleteMany({
          where: {
            OR: [{ expiresAt: { lt: cutoff } }, { revokedAt: { lt: cutoff } }],
          },
        }),
      ]);
      if (keys.count > 0 || tokens.count > 0) {
        this.logger.log({ idempotencyKeys: keys.count, refreshTokens: tokens.count }, 'Pruned expired auth and idempotency records');
      }
      return { idempotencyKeys: keys.count, refreshTokens: tokens.count };
    } finally {
      this.running = false;
    }
  }
}
