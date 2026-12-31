import { expect, test } from '@playwright/test';
import { lastOtp, shot } from './helpers';

// The studio's public pages (stage 8): no sign-in, both languages, account deletion.

const CLIENT = '+77010000020'; // the last seed client: no membership, used by no other spec

test('documents open without sign-in, in both languages', async ({ page }) => {
  await page.goto('/about');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Elastica');
  await shot(page, 'site-about');
  await page.getByRole('link', { name: 'Политика конфиденциальности' }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  await expect(page.getByText('Демо-текст (privacy)')).toBeVisible();
  await page.getByRole('link', { name: 'Қазақша' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Құпиялылық саясаты');
  await expect(page.getByText('Демо мәтін (privacy)')).toBeVisible();
  await page.getByRole('link', { name: 'Аккаунтты жою' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Elastica аккаунтын жою');
});

test('a client deletes her account with a code from SMS', async ({ page }) => {
  await page.goto('/delete-account');
  await shot(page, 'site-delete-account');
  await page.getByLabel('Номер телефона аккаунта').fill('8 701 000 00 20');
  await page.getByRole('button', { name: 'Получить код' }).click();
  await expect(page.getByLabel('Код из SMS')).toBeVisible();
  await page.getByLabel('Код из SMS').fill(lastOtp(CLIENT)!);
  const submit = page.getByRole('button', { name: 'Удалить аккаунт навсегда' });
  await expect(submit).toBeDisabled(); // until she confirms
  await page.getByLabel('Я понимаю').check();
  await submit.click();
  await expect(page.getByText('аккаунта с этим номером больше нет')).toBeVisible();
});
