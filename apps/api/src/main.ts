import 'reflect-metadata';
import { createApp } from './bootstrap';
import { APP_CONFIG, AppConfig } from './platform/config/config';

async function main(): Promise<void> {
  const app = await createApp();
  const config = app.get<AppConfig>(APP_CONFIG);
  const server = await app.listen(config.PORT);
  // Keep-alive timeout above AWS ALB idle timeout (60s) to prevent intermittent 502s.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
}

void main();
