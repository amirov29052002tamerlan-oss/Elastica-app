import { type Page, expect, test } from '@playwright/test';
import { shot, state } from './helpers';

// Stage 6 in the admin against the mock Altegio (apps/api `pnpm altegio:mock`, API started with
// ALTEGIO_BASE_URL pointing at it): the owner sets the branch location, checks the connection,
// runs a dry run, applies the import and reconciles to 100%. Runs last (file name order): the
// import adds clients and classes to the database.

const LOCATION = process.env.ALTEGIO_MOCK_LOCATION ?? '100500';

async function setMode(page: Page, mode: 'off' | 'import' | 'mirror') {
  const select = page.getByLabel('Режим');
  await expect(select).toBeEnabled();
  if ((await select.inputValue()) === mode) return;
  await select.selectOption(mode);
  await page.getByRole('button', { name: 'Сохранить режим' }).click();
  await expect(page.getByText('Режим сохранён')).toBeVisible();
}

test.skip(!process.env.ALTEGIO_MOCK_URL, 'needs the mock Altegio (ALTEGIO_MOCK_URL)');
test.use({ storageState: state('owner') });

test('owner imports from Altegio with a dry run and reconciles to 100%', async ({ page }) => {
  test.setTimeout(120_000);

  // branch location id in «Справочники → Филиалы»
  await page.goto('/directory');
  await page.getByRole('tab', { name: 'Филиалы' }).click();
  await page.getByRole('row').filter({ hasText: 'Нажимеденова' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('ID локации в Altegio').fill(LOCATION);
  await form.getByRole('button', { name: 'Сохранить' }).click();
  await expect(form).toBeHidden();
  await expect(page.getByRole('row').filter({ hasText: 'Нажимеденова' })).toContainText(LOCATION);

  // connection and mode
  await page.goto('/altegio');
  await expect(page.getByRole('heading', { name: 'Altegio', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Проверить подключение' }).click();
  await expect(page.getByText('Токены и номер сети')).toBeVisible();
  await setMode(page, 'import');

  // dry run: nothing changes, the report shows what would be created and linked
  await page.getByRole('button', { name: 'Пробный прогон' }).click();
  const clients = page.getByRole('row').filter({ hasText: 'Ученицы' });
  await expect(clients).toBeVisible({ timeout: 30_000 });
  // columns: what, total, created, linked, updated, unchanged, skipped
  const cell = async (row: typeof clients, i: number) =>
    Number(await row.getByRole('cell').nth(i).innerText());
  // three new clients (or already there on a repeated run), one without a phone is skipped
  expect((await cell(clients, 2)) + (await cell(clients, 5))).toBe(3);
  const trainers = page.getByRole('row').filter({ hasText: 'Тренеры' });
  expect((await cell(trainers, 3)) + (await cell(trainers, 5))).toBe(2); // linked by name
  await expect(page.getByRole('button', { name: /Требует внимания: [1-9]/ })).toBeVisible();
  await shot(page, 'altegio-dry-run');

  // apply
  await page.getByRole('button', { name: 'Применить' }).click();
  const confirm = page.getByRole('dialog');
  await expect(confirm).toContainText('Применить импорт?');
  await confirm.getByRole('button', { name: 'Применить' }).click();
  const lastImport = page.getByText('Последний импорт').locator('..');
  await expect(lastImport).toContainText('Готово', { timeout: 30_000 });

  // reconciliation: every imported membership matches Altegio
  await page.getByRole('button', { name: 'Сверить сейчас' }).click();
  await expect(page.getByText('100%')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Совпадает 3 из 3')).toBeVisible();
  await shot(page, 'altegio-reconciled');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot(page, 'altegio-reconciled-dark');
  await page.emulateMedia({ colorScheme: 'light' });

  // the imported client is in the clients list
  await page.goto('/clients');
  await page.getByLabel('Поиск учениц').fill('Айгерим');
  await expect(page.getByRole('row').filter({ hasText: 'Айгерим Тестова' })).toBeVisible();

  // back to «off» so a repeated run starts from the same mode
  await page.goto('/altegio');
  await setMode(page, 'off');
});
