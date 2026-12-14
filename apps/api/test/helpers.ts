import { randomBytes } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { inject } from 'vitest';
import { PrismaClient } from '../src/generated/prisma/client.js';

export const TEST_QR_KEY = randomBytes(32).toString('base64');

export function testPrisma() {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: inject('databaseUrl') }) });
}

/** Env for booting the Nest app against the test container. */
export function testEnv(): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'test',
    DATABASE_URL: inject('databaseUrl'),
    JWT_ACCESS_SECRET: 'test-access-secret-test-access-secret-1234',
    JWT_REFRESH_SECRET: 'test-refresh-secret-test-refresh-secret-123',
    QR_SECRET_ENC_KEY: TEST_QR_KEY,
    S3_ACCESS_KEY: 'test',
    S3_SECRET_KEY: 'test',
    REDIS_URL: inject('redisUrl'),
    JOBS_ENABLED: 'false',
  };
}
