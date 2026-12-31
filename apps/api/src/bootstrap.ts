import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { RedisIoAdapter } from './common/realtime/redis-io.adapter.js';
import { openApiComponents } from './common/zod/zod.js';
import { ENV, type Env } from './config/env.js';

/** Shared app setup for main.ts and e2e tests. */
export function configureApp(app: INestApplication) {
  const env = app.get<Env>(ENV);
  app.enableCors({ origin: env.CORS_ORIGINS, credentials: true });
  app.enableShutdownHooks();
  app.useWebSocketAdapter(new RedisIoAdapter(app));

  // behind Caddy (and the admin's server) in private networks: @Ip() is the visitor's address
  (app as NestExpressApplication).set('trust proxy', ['loopback', 'linklocal', 'uniquelocal']);

  if (env.API_DOCS_ENABLED ?? env.NODE_ENV !== 'production') {
    SwaggerModule.setup('docs', app, buildOpenApi(app), { jsonDocumentUrl: 'docs/openapi.json' });
  }
  return app;
}

/** OpenAPI document of the API; packages/api-client is generated from it. */
export function buildOpenApi(app: INestApplication) {
  const config = new DocumentBuilder()
    .setTitle('Elastica API')
    .setVersion('0.0.0')
    .addBearerAuth()
    .addApiKey({ type: 'apiKey', in: 'header', name: 'X-Kiosk-Token' }, 'kiosk')
    .addGlobalParameters({
      name: 'Idempotency-Key',
      in: 'header',
      required: false,
      description:
        'Optional on mutating requests: a repeated request with the same key replays the first response',
    })
    .build();
  const document = SwaggerModule.createDocument(app, config, {
    operationIdFactory: (controllerKey, methodKey) =>
      `${controllerKey.replace(/Controller$/, '').replace(/^./, (c) => c.toLowerCase())}${methodKey.replace(/^./, (c) => c.toUpperCase())}`,
  });
  document.components = {
    ...document.components,
    schemas: { ...(document.components?.schemas ?? {}), ...(openApiComponents() as object) },
  };
  return document;
}
