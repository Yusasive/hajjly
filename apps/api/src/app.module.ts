import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { ThrottlerStorageRedisService } from '@nest-lab/throttler-storage-redis';
import Redis from 'ioredis';
import { HealthController } from './health/health.controller';
import { IntegrationsModule } from './integrations/integrations.module';
import { BookingModule } from './modules/booking';
import { CatalogueModule } from './modules/catalogue';
import { EngagementModule } from './modules/engagement';
import { FulfilmentModule } from './modules/fulfilment';
import { MoneyModule } from './modules/money';
import { AuthGuard, CsrfGuard, IdentityModule, RolesGuard } from './modules/identity';
import { RequestContextMiddleware } from './platform/context/request-context.middleware';
import { ErrorFilter } from './platform/http/error.filter';
import { PlatformModule } from './platform/platform.module';
import { REDIS } from './platform/redis/redis.module';

@Module({
  imports: [
    PlatformModule,
    IntegrationsModule,
    ThrottlerModule.forRootAsync({
      inject: [REDIS],
      // TRD 13: 100 requests per minute by default; auth routes set tighter limits.
      useFactory: (redis: Redis) => ({
        throttlers: [{ name: 'default', ttl: 60_000, limit: 100 }],
        storage: new ThrottlerStorageRedisService(redis),
      }),
    }),
    IdentityModule,
    CatalogueModule,
    BookingModule,
    MoneyModule,
    FulfilmentModule,
    EngagementModule,
  ],
  controllers: [HealthController],
  providers: [
    // Guards run in this order.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useExisting: CsrfGuard },
    { provide: APP_GUARD, useExisting: AuthGuard },
    { provide: APP_GUARD, useExisting: RolesGuard },
    { provide: APP_FILTER, useClass: ErrorFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware).forRoutes('*path');
  }
}
