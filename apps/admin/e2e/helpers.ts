import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Page, expect } from '@playwright/test';

export const STATE_DIR = join(dirname(fileURLToPath(import.meta.url)), '.auth');
export const state = (role: 'owner' | 'admin' | 'trainer') => join(STATE_DIR, `${role}.json`);

// Seed staff (apps/api/prisma/seed/data.ts): owner, admin and the first trainer.
export const PHONES = {
  owner: '+77000000001',
  admin: '+77000000002',
  trainer: '+77000000011',
} as const;

/** The mock OTP sender prints «OTP for +770***01: 123456» to the API log. */
export function lastOtp(phone: string): string | undefined {
  const log = process.env.API_LOG;
  if (!log) throw new Error('API_LOG (path of the API log) is required');
  const mask = `${phone.slice(0, 4)}***${phone.slice(-2)}`;
  const hits = [...readFileSync(log, 'utf8').matchAll(/OTP for (\S+): (\d{6})/g)].filter(
    (m) => m[1] === mask,
  );
  return hits.at(-1)?.[2];
}

export async function login(page: Page, phone: string) {
  const before = lastOtp(phone);
  await page.goto('/login');
  await page.getByLabel('Номер телефона').fill(phone);
  await page.getByRole('button', { name: 'Получить код' }).click();
  await expect(page.getByLabel('Код из SMS')).toBeVisible();
  await expect.poll(() => lastOtp(phone)).not.toBe(before);
  await page.getByLabel('Код из SMS').fill(lastOtp(phone)!);
  await page.getByRole('button', { name: 'Войти' }).click();
  try {
    await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });
  } catch (err) {
    throw new Error(`sign-in as ${phone} failed: ${await page.locator('main').innerText()}`, {
      cause: err,
    });
  }
}

/** Screenshots for the stage report go to SHOTS_DIR when it is set. */
export async function shot(page: Page, name: string) {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  await page.waitForLoadState('networkidle');
  await page.screenshot({ path: join(dir, `${name}.png`), fullPage: false });
}
