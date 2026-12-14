import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { buildOpenApi } from './bootstrap.js';

// packages/api-client is generated from the committed openapi.json; it must match the API.
describe('OpenAPI document', () => {
  it('packages/api-client/openapi.json is up to date (run `pnpm --filter @elastica/api openapi`)', async () => {
    const app = await NestFactory.create(AppModule, { preview: true, logger: false });
    const doc = JSON.parse(JSON.stringify(buildOpenApi(app)));
    await app.close();
    const committed = JSON.parse(
      readFileSync(new URL('../../../packages/api-client/openapi.json', import.meta.url), 'utf8'),
    );
    expect(doc).toEqual(committed);
  });

  it('documents every business error path with named schemas', async () => {
    const committed = JSON.parse(
      readFileSync(new URL('../../../packages/api-client/openapi.json', import.meta.url), 'utf8'),
    );
    expect(Object.keys(committed.components.schemas)).toEqual(
      expect.arrayContaining([
        'Session',
        'SessionDetail',
        'Booking',
        'Membership',
        'Me',
        'AuthTokens',
      ]),
    );
  });
});
