import { execSync } from 'node:child_process';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer } from '@testcontainers/redis';

/** Starts real Postgres 16 and Redis 7 for the whole run and applies migrations. */
export default async function globalSetup(): Promise<void> {
  const [pg, redis] = await Promise.all([
    new PostgreSqlContainer('postgres:16-alpine').withDatabase('hajjly_test').start(),
    new RedisContainer('redis:7-alpine').start(),
  ]);

  const env = {
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: `${pg.getConnectionUri()}?schema=public`,
    REDIS_URL: redis.getConnectionUrl(),
    WEB_ORIGIN: 'http://localhost:3000',
    JWT_ACCESS_SECRET: 'test-secret-test-secret-test-secret-test',
    OTP_PEPPER: 'test-pepper-test-pepper-test-pepper-test',
    FIELD_ENCRYPTION_KEYS: 'k1:MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=',
    SMTP_URL: 'smtp://localhost:1025',
    EMAIL_FROM: 'Hajjly <test@hajjly.com>',
    SMS_PROVIDER: 'log',
    OUTBOX_RELAY_AUTOSTART: 'false',
  };
  Object.assign(process.env, env);

  execSync('npx prisma migrate deploy', { env: { ...process.env, ...env }, stdio: 'pipe' });
  (globalThis as Record<string, unknown>).__CONTAINERS__ = [pg, redis];
}
