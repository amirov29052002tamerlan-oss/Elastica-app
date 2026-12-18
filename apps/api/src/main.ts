import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './bootstrap.js';
import { ENV, type Env } from './config/env.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true }); // webhooks check signatures of raw bodies
  configureApp(app);
  const env = app.get<Env>(ENV);
  await app.listen(env.PORT, '0.0.0.0');
}

await bootstrap();
