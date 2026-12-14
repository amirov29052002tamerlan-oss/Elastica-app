import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    coverage: {
      provider: 'v8',
      // stage 1 criterion: domain services covered by tests >= 80%
      include: [
        'src/modules/**/*.service.ts',
        'src/modules/**/eligibility.ts',
        'src/common/**/*.ts',
      ],
      exclude: ['src/generated/**'],
      reporter: ['text-summary', 'text'],
      thresholds: {
        'src/modules/**/*.service.ts': { lines: 80, statements: 80, functions: 80, branches: 75 },
      },
    },
    projects: [
      {
        extends: true,
        test: { name: 'unit', include: ['src/**/*.spec.ts'] },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          include: ['test/**/*.test.ts'],
          // Testcontainers: one Postgres for the whole run, started in globalSetup.
          globalSetup: ['test/global-setup.ts'],
          testTimeout: 60_000,
          hookTimeout: 120_000,
          fileParallelism: false,
        },
      },
    ],
  },
});
