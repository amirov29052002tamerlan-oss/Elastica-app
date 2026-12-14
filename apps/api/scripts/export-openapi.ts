// Writes the OpenAPI document to packages/api-client/openapi.json without a database or Redis:
// the Nest app is created in preview mode (no providers are instantiated).
import 'reflect-metadata';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module.js';
import { buildOpenApi } from '../src/bootstrap.js';

const out = fileURLToPath(new URL('../../../packages/api-client/openapi.json', import.meta.url));
const app = await NestFactory.create(AppModule, { preview: true, logger: false });
const doc = buildOpenApi(app);
writeFileSync(out, `${JSON.stringify(doc, null, 2)}\n`);
await app.close();
console.warn(`OpenAPI: ${Object.keys(doc.paths).length} paths -> ${out}`);
