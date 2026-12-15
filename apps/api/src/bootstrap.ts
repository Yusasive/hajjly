import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { APP_CONFIG, AppConfig } from './platform/config/config';

/** Applies HTTP-level settings. Shared by main.ts and the e2e tests. */
export function configureHttp(app: INestApplication): void {
  const config = app.get<AppConfig>(APP_CONFIG);
  const express = app as NestExpressApplication;
  express.set('trust proxy', 1); // behind the ALB: use X-Forwarded-For for req.ip
  express.disable('x-powered-by');
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({ origin: config.WEB_ORIGIN, credentials: true, allowedHeaders: ['content-type', 'x-csrf-token', 'x-request-id', 'idempotency-key', 'authorization'], exposedHeaders: ['content-disposition'] });
  app.setGlobalPrefix('api/v1');
  app.enableShutdownHooks();
}

export async function createApp(): Promise<INestApplication> {
  // rawBody: webhook signatures are computed over the exact bytes Paystack sent.
  const app = await NestFactory.create(AppModule, { bufferLogs: true, rawBody: true });
  app.useLogger(app.get(Logger));
  configureHttp(app);
  return app;
}
