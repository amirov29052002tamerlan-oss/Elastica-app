import { type Page, expect, test } from '@playwright/test';
import { shot, state } from './helpers';

// The three stage-4 scenarios: an admin without a developer builds a week of schedule, sells a
// membership at the desk and corrects a balance with a mandatory comment (seen in the audit log).

test.describe('admin', () => {
  test.use({ storageState: state('admin') });

  test('builds a week of schedule from a template', async ({ page }) => {
    await page.goto('/schedule/templates');
    await page.getByRole('button', { name: 'Новый шаблон' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Направление').selectOption({ index: 1 });
    await dialog.getByLabel('Тренер').selectOption({ index: 1 });
    await dialog.getByRole('button', { name: 'Пн', exact: true }).click();
    await dialog.getByRole('button', { name: 'Ср', exact: true }).click();
    await dialog.getByLabel('Время', { exact: true }).fill('21:40');
    await dialog.getByRole('button', { name: 'Проверить' }).click();
    await expect(dialog.getByText(/Будет создано занятий: \d+/)).toBeVisible();
    await shot(page, 'template-preview');
    await dialog.getByRole('button', { name: /^Создать \(\d+\)$/ }).click();
    await expect(page.getByText('Шаблон создан')).toBeVisible();

    await page.goto('/schedule');
    await page.getByRole('button', { name: 'Следующая неделя' }).click();
    await expect(page.getByRole('link', { name: /^21:40 / })).toHaveCount(2);
    await shot(page, 'schedule-week');
  });

  test('sells a membership for cash and corrects its balance with a comment', async ({ page }) => {
    // a new client who came to the desk: created here, so the card starts empty
    const phone = `+7709${String(Date.now()).slice(-7)}`;
    await page.goto('/clients');
    await page.getByRole('button', { name: 'Новая ученица' }).click();
    const form = page.getByRole('dialog');
    await form.getByLabel('Телефон').fill(phone);
    await form.getByLabel('Имя').fill('Алия');
    await form.getByLabel('Фамилия').fill('Тестова');
    await form.getByRole('button', { name: 'Создать' }).click();
    await page.waitForURL(/\/clients\/[0-9a-f-]{36}$/);
    await expect(page.getByText('Абонементов нет')).toBeVisible();
    const cards = page.getByTestId('membership-card');
    const comment = `Подарок за отзыв ${phone.slice(-4)}`;

    await page.getByRole('button', { name: 'Продать абонемент' }).first().click();
    const sale = page.getByRole('dialog');
    const typeName = await pickCountedType(page);
    await expect(sale.getByRole('radio', { name: 'Наличные' })).toBeChecked();
    await shot(page, 'sale-dialog');
    await sale.getByRole('button', { name: /^Оплачено / }).click();
    await expect(page.getByText('Абонемент продан')).toBeVisible();
    await expect(cards).toHaveCount(1);

    const card = cards.first();
    await expect(card).toContainText(typeName.name);
    await expect(card.getByTestId('visits-left')).toHaveText(
      `Осталось ${typeName.visits} из ${typeName.visits}`,
    );
    await card.getByRole('button', { name: 'Скорректировать' }).click();
    const adjust = page.getByRole('dialog');
    await adjust.getByLabel(/Изменение/).fill('2');
    const submit = adjust.getByRole('button', { name: 'Скорректировать' });
    await expect(submit).toBeDisabled(); // the comment is mandatory
    await adjust.getByLabel('Комментарий').fill(comment);
    await shot(page, 'adjust-dialog');
    await submit.click();
    await expect(page.getByText('Остаток изменён')).toBeVisible();
    await expect(card.getByTestId('visits-left')).toHaveText(
      `Осталось ${typeName.visits + 2} из ${typeName.visits}`,
    );
    await shot(page, 'client-card');

    await page.goto('/audit');
    const entry = page.locator('details').filter({ hasText: `«${comment}»` });
    await expect(entry).toHaveCount(1);
    await expect(entry).toContainText('корректировка остатка');
    await entry.locator('summary').click();
    await expect(entry.getByRole('cell', { name: 'visitsLeft' })).toBeVisible();
    await shot(page, 'audit');
  });
});

test.describe('trainer', () => {
  test.use({ storageState: state('trainer') });

  test('sees only her cabinet', async ({ page }) => {
    await page.goto('/clients');
    await page.waitForURL('**/trainer');
    await expect(page.getByRole('heading', { name: /Здравствуйте/ })).toBeVisible();
    await page.getByRole('tab', { name: 'Неделя' }).click();
    await expect(page.getByTestId('session-row').first()).toBeVisible();
    await shot(page, 'trainer-cabinet');
    // the server checks roles too, not only the menu
    const res = await page.request.get('/api/admin/clients');
    expect(res.status()).toBe(403);
    await page.getByTestId('session-row').first().click();
    await expect(page.getByRole('heading', { name: 'Состав группы' })).toBeVisible();
  });
});

/** Picks the first membership type with 4+ visits (not a trial or single class) and returns its name and visits. */
async function pickCountedType(page: Page): Promise<{ name: string; visits: number }> {
  const dialog = page.getByRole('dialog');
  const select = dialog.getByLabel('Абонемент');
  const options = await select.locator('option').allTextContents();
  for (let i = 1; i < options.length; i++) {
    await select.selectOption({ index: i });
    const info = dialog.locator('p', { hasText: /^(Занятий: \d+|Безлимит)/ });
    const text = (await info.textContent()) ?? '';
    const m = /Занятий: (\d+)/.exec(text);
    if (m && Number(m[1]) >= 4) return { name: options[i]!.split(' · ')[0]!, visits: Number(m[1]) };
  }
  throw new Error('no membership type with a visit count');
}
