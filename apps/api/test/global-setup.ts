import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import pg from 'pg';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
    redisUrl: string;
  }
}

let container: StartedPostgreSqlContainer | undefined;
let redis: StartedRedisContainer | undefined;
let dropDb: (() => Promise<void>) | undefined;

/**
 * One real Postgres 16 and one Redis per test run, migrated with the real migrations.
 * Testcontainers by default (CI). Where Docker is unavailable, set TEST_DATABASE_URL
 * (a server where the user may create databases) and TEST_REDIS_URL: a fresh database
 * is created for the run and dropped afterwards.
 */
export async function setup(project: TestProject) {
  let databaseUrl: string;
  if (process.env.TEST_DATABASE_URL) {
    const admin = new URL(process.env.TEST_DATABASE_URL);
    const name = `elastica_test_${randomBytes(4).toString('hex')}`;
    const client = new pg.Client({ connectionString: admin.toString() });
    await client.connect();
    await client.query(`CREATE DATABASE "${name}"`);
    await client.end();
    const url = new URL(admin);
    url.pathname = `/${name}`;
    databaseUrl = url.toString();
    dropDb = async () => {
      const c = new pg.Client({ connectionString: admin.toString() });
      await c.connect();
      await c.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      await c.end();
    };
  } else {
    container = await new PostgreSqlContainer('postgres:16-alpine')
      .withDatabase('elastica_test')
      .withUsername('test')
      .withPassword('test')
      .start();
    databaseUrl = container.getConnectionUri();
  }

  let redisUrl: string;
  if (process.env.TEST_REDIS_URL) {
    redisUrl = process.env.TEST_REDIS_URL;
  } else {
    redis = await new RedisContainer('redis:7-alpine').start();
    redisUrl = redis.getConnectionUrl();
  }

  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: 'inherit',
  });
  project.provide('databaseUrl', databaseUrl);
  project.provide('redisUrl', redisUrl);
}

export async function teardown() {
  await dropDb?.();
  await container?.stop();
  await redis?.stop();
}
