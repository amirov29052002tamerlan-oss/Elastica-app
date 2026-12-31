import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { shot, state } from './helpers';

// Stage 7: the owner reads and downloads reports; an administrator writes a mailing, sees how
// many clients get it and starts it.

const REPORTS = [
  ['Заполняемость', 'occupancy'],
  ['Посещения', 'visits'],
  ['Продажи', 'sales'],
  ['Неявки', 'no-shows'],
  ['Ученицы', 'clients'],
] as const;

test.describe('reports', () => {
  test.use({ storageState: state('owner') });

  test('the owner opens every report and downloads Excel', async ({ page }) => {
    await page.goto('/reports');
    await page.getByLabel('Период').selectOption('d30');
    await expect(page.getByTestId('report-summary')).toContainText('Выручка');
    await shot(page, 'reports-summary');
    for (const [tab, name] of REPORTS) {
      await page.getByRole('tab', { name: tab }).click();
      await expect(page.getByTestId(`report-${name}`)).toBeVisible();
      await shot(page, `reports-${name}`);
    }

    await page.getByRole('tab', { name: 'Продажи' }).click();
    const wait = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Excel', exact: true }).click();
    const file = await wait;
    expect(file.suggestedFilename()).toMatch(/\.xlsx$/);
    // an .xlsx is a zip archive; an error page would not be
    expect(
      readFileSync(await file.path())
        .subarray(0, 2)
        .toString(),
    ).toBe('PK');

    await page.getByLabel('С', { exact: true }).fill('2020-01-01');
    await expect(page.getByText('Проверьте даты')).toBeVisible();
  });

  test('dark theme', async ({ page }) => {
    test.skip(!process.env.SHOTS_DIR, 'SHOTS_DIR not set');
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/reports');
    await page.getByLabel('Период').selectOption('d30');
    for (const [tab, name] of REPORTS.slice(0, 3)) {
      await page.getByRole('tab', { name: tab }).click();
      await expect(page.getByTestId(`report-${name}`)).toBeVisible();
      await shot(page, `reports-${name}-dark`);
    }
  });
});

test.describe('an administrator', () => {
  test.use({ storageState: state('admin') });

  test('has no reports', async ({ page }) => {
    await page.goto('/campaigns');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Рассылки');
    await expect(page.getByRole('link', { name: 'Отчёты' })).toHaveCount(0);
    expect((await page.request.get('/api/admin/reports/summary')).status()).toBe(403);
  });

  test('sends a mailing to clients who agreed', async ({ page }) => {
    const title = `Скидка на растяжку ${Date.now() % 100_000}`;
    await page.goto('/campaigns');
    await page.getByRole('button', { name: 'Новая рассылка' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Кому').selectOption('all');
    await expect(dialog.getByTestId('campaign-audience')).toContainText(/Получат: [1-9]\d* из \d+/);
    const next = dialog.getByRole('button', { name: 'Отправить…' });
    await expect(next).toBeDisabled(); // both languages are needed
    await dialog.getByLabel('Заголовок (рус)').fill(title);
    await dialog.getByLabel('Заголовок (каз)').fill('Созылуға жеңілдік');
    await dialog.getByLabel('Текст (рус)').fill('До конца недели абонемент на 8 занятий дешевле.');
    await dialog.getByLabel('Текст (каз)').fill('Апта соңына дейін 8 сабаққа абонемент арзан.');
    await dialog.getByLabel('Куда ведёт').selectOption('app:catalog');
    await shot(page, 'campaign-editor');
    await next.click();
    await expect(page.getByRole('dialog')).toContainText(`«${title}»`);
    await shot(page, 'campaign-confirm');
    await page.getByTestId('campaign-send-now').click();

    await expect(page.getByRole('dialog')).toContainText(title);
    // sent within a minute by the background job; CI runs the API without jobs
    if (process.env.JOBS_RUN)
      await expect(page.getByTestId('campaign-stats')).toBeVisible({ timeout: 45_000 });
    else await expect(page.getByRole('dialog')).toContainText('Запланирована');
    await shot(page, 'campaign-result');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('row').filter({ hasText: title })).toBeVisible();
    await shot(page, 'campaigns-list');
  });
});
