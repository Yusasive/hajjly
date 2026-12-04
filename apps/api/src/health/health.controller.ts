import { Controller, Get, HttpException, HttpStatus, Inject } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import Redis from 'ioredis';
import { Public } from '../modules/identity';
import { PrismaService } from '../platform/prisma/prisma.service';
import { REDIS } from '../platform/redis/redis.module';

/** Used by the load balancer and Better Stack uptime checks (TRD 15). */
@Public()
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  @Get()
  async check(): Promise<{ status: 'ok'; database: 'ok'; redis: 'ok' }> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      await this.redis.ping();
      return { status: 'ok', database: 'ok', redis: 'ok' };
    } catch {
      throw new HttpException({ error: { code: 'INTERNAL_ERROR', message: 'Dependency check failed', details: {} } }, HttpStatus.SERVICE_UNAVAILABLE);
    }
  }
}
