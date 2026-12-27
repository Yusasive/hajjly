import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { AuditModule } from './audit/audit.module';
import { APP_CONFIG, AppConfig } from './config/config';
import { ConfigModule } from './config/config.module';
import { CryptoModule } from './crypto/crypto.module';
import { loggerParams } from './logging/logger';
import { OutboxModule } from './outbox/outbox.module';
import { PrismaModule } from './prisma/prisma.module';
import { RedisModule } from './redis/redis.module';
import { PlatformRulesModule } from './rules/platform-rules.module';

/** Shared infrastructure used by both the api and worker processes. */
@Module({
  imports: [
    ConfigModule,
    LoggerModule.forRootAsync({ inject: [APP_CONFIG], useFactory: (config: AppConfig) => loggerParams(config) }),
    PrismaModule,
    RedisModule,
    AuditModule,
    OutboxModule,
    CryptoModule,
    PlatformRulesModule,
  ],
})
export class PlatformModule {}
