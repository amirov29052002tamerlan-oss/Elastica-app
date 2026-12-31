import { defineConfig } from '@playwright/test';

// E2E for the web admin against a running stack: API (seeded DB, OTP_PROVIDER=mock, its log
// in API_LOG) and the admin on ADMIN_URL. See e2e/README.md.
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL: process.env.ADMIN_URL ?? 'http://localhost:3001',
    locale: 'ru-RU',
    timezoneId: 'Asia/Almaty',
    viewport: { width: 1360, height: 860 },
    deviceScaleFactor: process.env.SHOTS_DIR ? 2 : 1,
    trace: 'off',
  },
});
