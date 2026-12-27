import { Controller, Get, HttpException, HttpStatus, Inject } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import Redis from 'ioredis';
import { Public } from '../modules/identity';
import { PrismaService } from '../platform/prisma/prisma.service';
import { REDIS } from '../platform/redis/redis.module';

const withTimeout = <T>(p: Promise<T>, ms = 2000): Promise<T> =>
  Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Dependency check timed out')), ms))]);

/** Used by the load balancer and Better Stack uptime checks (TRD 15). */
@Public()
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  @Get('live')
  live(): { status: 'ok' } {
    return { status: 'ok' };
  }

  @Get('ready')
  ready(): Promise<{ status: 'ok'; database: 'ok'; redis: 'ok' }> {
    return this.check();
  }

  @Get()
  async check(): Promise<{ status: 'ok'; database: 'ok'; redis: 'ok' }> {
    try {
      await Promise.all([withTimeout(this.prisma.$queryRaw`SELECT 1`), withTimeout(this.redis.ping())]);
      return { status: 'ok', database: 'ok', redis: 'ok' };
    } catch {
      throw new HttpException({ error: { code: 'INTERNAL_ERROR', message: 'Dependency check failed', details: {} } }, HttpStatus.SERVICE_UNAVAILABLE);
    }
  }
}
