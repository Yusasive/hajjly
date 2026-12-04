import 'reflect-metadata';
import { createApp } from './bootstrap';
import { APP_CONFIG, AppConfig } from './platform/config/config';

async function main(): Promise<void> {
  const app = await createApp();
  const config = app.get<AppConfig>(APP_CONFIG);
  await app.listen(config.PORT);
}

void main();
