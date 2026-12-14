import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// Load .env from the app folder or the repo root (Node >= 22 built-in loader).
for (const file of ['.env', '../../.env']) {
  if (existsSync(file)) process.loadEnvFile(file);
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed/index.ts',
  },
  datasource: {
    // `prisma generate` does not connect; a placeholder keeps it working without a database.
    url: process.env.DATABASE_URL ?? 'postgresql://placeholder@localhost:5432/placeholder',
    // Used by `prisma migrate diff --from-migrations` in CI to replay migrations.
    shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL,
  },
});
