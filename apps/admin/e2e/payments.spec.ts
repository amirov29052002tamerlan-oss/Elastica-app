import { type APIRequestContext, expect, test } from '@playwright/test';
import { lastOtp, shot, state } from './helpers';

// Stage 5 in the admin: an order paid by a Kaspi Pay link is confirmed by an administrator
// («Оплачено»), then the owner refunds it. The client buys through the API, as the app does.

const API = process.env.API_URL ?? 'http://localhost:3000';

async function newClientOrder(request: APIRequestContext) {
  const phone = `+7708${String(Date.now()).slice(-7)}`;
  await request.post(`${API}/auth/otp/request`, { data: { phone } });
  await expect.poll(() => lastOtp(phone)).toBeTruthy();
  const tokens = await (
    await request.post(`${API}/auth/otp/verify`, { data: { phone, code: lastOtp(phone) } })
  ).json();
  const headers = { Authorization: `Bearer ${tokens.accessToken}` };
  await request.patch(`${API}/me`, { headers, data: { firstName: 'Дана', lastName: 'Оплатова' } });
  const types = await (await request.get(`${API}/membership-types`)).json();
  const type = types.find((x: { isTrial: boolean }) => !x.isTrial) ?? types[0];
  const res = await request.post(`${API}/orders`, { headers, data: { typeId: type.id } });
  expect(res.status()).toBe(201);
  return (await res.json()) as { id: string; number: string; amountKzt: number };
}

test('admin confirms a payment by hand, the owner refunds it', async ({ browser, request }) => {
  const order = await newClientOrder(request);

  // admin: «Оплачено» with a comment
  const adminCtx = await browser.newContext({ storageState: state('admin') });
  const admin = await adminCtx.newPage();
  await admin.goto('/payments');
  await admin.getByLabel('Номер заказа, телефон или имя').fill(order.number);
  const row = admin.getByRole('row').filter({ hasText: order.number });
  await expect(row).toContainText('Ждёт оплаты');
  await shot(admin, 'payments-list');
  await row.click();
  const dialog = admin.getByRole('dialog');
  await expect(dialog).toContainText(`Заказ ${order.number}`);
  await expect(dialog.getByTestId('order-refund')).toHaveCount(0); // admin cannot refund
  await shot(admin, 'order-detail');
  await dialog.getByTestId('order-confirm').click();
  const submit = dialog.getByTestId('order-action-submit');
  await expect(submit).toBeDisabled(); // the comment is mandatory
  await dialog.getByTestId('order-action-comment').fill(`Нашли в Kaspi Pay ${order.number}`);
  await shot(admin, 'order-confirm');
  await submit.click();
  await expect(admin.getByText('Оплата подтверждена, абонемент выдан')).toBeVisible();
  await expect(dialog).toContainText('Оплачен');
  await expect(dialog).toContainText('Активен');
  await adminCtx.close();

  // owner: refund half, the membership closes
  const ownerCtx = await browser.newContext({ storageState: state('owner') });
  const owner = await ownerCtx.newPage();
  await owner.goto(`/payments?order=${order.id}`);
  const od = owner.getByRole('dialog');
  await od.getByTestId('order-refund').click();
  await od.getByLabel('Сумма возврата, ₸').fill(String(Math.floor(order.amountKzt / 2)));
  await od.getByTestId('order-action-comment').fill('Переезд в другой город');
  await shot(owner, 'order-refund');
  await od.getByTestId('order-action-submit').click();
  await expect(owner.getByText(/Возврат оформлен/)).toBeVisible();
  await expect(od).toContainText('Возврат');
  await expect(od).toContainText('Отменён'); // membership status
  await ownerCtx.close();
});
