import { mkdirSync } from 'node:fs';
import { type FullConfig, chromium } from '@playwright/test';
import { PHONES, STATE_DIR, login, state } from './helpers';

/** One sign-in per role, saved as cookies: OTP limits allow only a few codes per number. */
export default async function globalSetup(config: FullConfig) {
  mkdirSync(STATE_DIR, { recursive: true });
  const baseURL = config.projects[0]!.use.baseURL!;
  const browser = await chromium.launch();
  for (const role of ['owner', 'admin', 'trainer'] as const) {
    const ctx = await browser.newContext({ baseURL, locale: 'ru-RU', timezoneId: 'Asia/Almaty' });
    const page = await ctx.newPage();
    await login(page, PHONES[role]);
    await ctx.storageState({ path: state(role) });
    await ctx.close();
  }
  await browser.close();
}
