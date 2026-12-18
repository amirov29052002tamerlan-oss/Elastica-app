// End-to-end check of the stage 5 criterion on the web build of the app, with the mock provider:
// sign-in -> catalog -> «Оплатить в Kaspi» -> mock payment page «Оплатить» -> «Абонемент оформлен»
// -> the new membership is in the list and the order is paid.
//
// Needs the same stack as happy-path.mjs (API with the seed, OTP_PROVIDER=mock,
// PAYMENT_PROVIDER=mock, the API log, the web build on APP_URL):
//   node e2e/buy-membership.mjs --api-log /tmp/api.log [--shots ./shots] [--theme dark] [--locale kk]
import { mkdir, readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .reduce(
      (acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc),
      [],
    ),
);
const API = process.env.API_URL ?? 'http://localhost:3000';
const APP = process.env.APP_URL ?? 'http://localhost:8081';
const LOG = args['api-log'];
const SHOTS = args.shots;
const THEME = args.theme === 'dark' ? 'dark' : 'light';
const LOCALE = args.locale === 'kk' ? 'kk' : 'ru';
const CLIENT = process.env.CLIENT_PHONE ?? '+77010000002'; // seed client
const OWNER = '+77000000001';
if (!LOG) throw new Error('--api-log <file> is required (mock OTP codes are read from it)');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const step = (s) => console.log(`- ${s}`);

async function lastOtp(phone) {
  const tail = `${phone.slice(0, 4)}***${phone.slice(-2)}`;
  for (let i = 0; i < 40; i++) {
    const lines = (await readFile(LOG, 'utf8'))
      .split('\n')
      .filter((l) => l.includes(`OTP for ${tail}`));
    const m = lines.at(-1)?.match(/: (\d{6})/);
    if (m) return m[1];
    await sleep(250);
  }
  throw new Error(`no OTP for ${phone} in ${LOG}`);
}

async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(method !== 'GET' ? { 'Idempotency-Key': crypto.randomUUID() } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!res.ok) throw Object.assign(new Error(`${method} ${path}: ${res.status} ${text}`), { data });
  return data;
}

async function signInApi(phone) {
  try {
    await api('/auth/otp/request', { method: 'POST', body: { phone } });
  } catch (e) {
    if (e.data?.code !== 'RATE_LIMITED') throw e;
    await sleep(((e.data.details?.retryAfterSec ?? 1) + 1) * 1000);
    await api('/auth/otp/request', { method: 'POST', body: { phone } });
  }
  return api('/auth/otp/verify', { method: 'POST', body: { phone, code: await lastOtp(phone) } });
}

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: SHOTS ? 2 : 1,
  locale: LOCALE === 'kk' ? 'kk-KZ' : 'ru-RU',
  colorScheme: THEME,
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
if (SHOTS) await mkdir(SHOTS, { recursive: true });
const shot = async (name, p = page) => {
  if (!SHOTS) return;
  await sleep(600);
  await p.screenshot({ path: `${SHOTS}/${name}-${THEME}-${LOCALE}.png` });
};
const byTestId = (id) => page.getByTestId(id);

const owner = await signInApi(OWNER);
const settingsBefore = await api('/settings', { token: owner.accessToken });
await api('/settings', {
  method: 'PATCH',
  token: owner.accessToken,
  body: { otp_resend_sec: 0, otp_max_per_hour: 100 },
});
try {
  const client = await signInApi(CLIENT);
  if (LOCALE !== client.user?.locale)
    await api('/me', { method: 'PATCH', token: client.accessToken, body: { locale: LOCALE } });
  const catalog = await api('/membership-types');
  const type = catalog.find((m) => !m.isTrial && m.visitsCount && m.visitsCount > 1) ?? catalog[0];
  const ordersBefore = await api('/me/orders', { token: client.accessToken });
  step(`buying «${type.nameRu}» for ${type.priceKzt} ₸`);

  step('sign in by phone and SMS code');
  await page.goto(APP);
  await byTestId('phone-input').waitFor();
  await byTestId('phone-input').fill(CLIENT.slice(2));
  await byTestId('get-code').click();
  await byTestId('code-input').waitFor();
  await byTestId('code-input').fill(await lastOtp(CLIENT));
  await byTestId('home-checkin').waitFor();

  step('catalog -> checkout');
  await page.goto(`${APP}/memberships?tab=catalog`);
  await byTestId(`buy-${type.id}`).waitFor();
  await shot('01-catalog');
  await byTestId(`buy-${type.id}`).click();
  await byTestId('pay-kaspi').waitFor();
  await shot('02-checkout');

  step('«Оплатить в Kaspi» opens the payment page (mock)');
  const [payPage] = await Promise.all([ctx.waitForEvent('page'), byTestId('pay-kaspi').click()]);
  await payPage.waitForLoadState();
  await byTestId('order-waiting').waitFor();
  await shot('03-waiting');
  await payPage.setViewportSize({ width: 390, height: 844 });
  await shot('04-mock-page', payPage);
  await payPage.getByRole('button', { name: 'Оплатить' }).click();
  await payPage.getByText('Оплачено').waitFor();
  await payPage.close();

  step('the app sees the payment by polling');
  await byTestId('order-paid').waitFor({ timeout: 15_000 });
  await shot('05-paid');

  const ordersAfter = await api('/me/orders', { token: client.accessToken });
  const order = ordersAfter.find((o) => !ordersBefore.some((b) => b.id === o.id));
  if (!order || order.status !== 'paid' || !order.membership)
    throw new Error(`order not paid: ${JSON.stringify(order)}`);
  if (order.amountKzt !== type.priceKzt) throw new Error('amount differs from the catalog');
  const mine = await api('/me/memberships', { token: client.accessToken });
  if (!mine.some((m) => m.id === order.membership.id)) throw new Error('membership not listed');
  step(`order ${order.number} paid, membership ${order.membership.visitsLeft} visits`);

  step('payment history in the profile');
  await page.goto(`${APP}/payments`);
  await byTestId(`payment-${order.number}`).waitFor();
  await shot('06-payments');

  if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`);
  console.log('OK');
} catch (e) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/failure.png` });
  throw e;
} finally {
  await api('/settings', {
    method: 'PATCH',
    token: owner.accessToken,
    body: {
      otp_resend_sec: settingsBefore.otp_resend_sec,
      otp_max_per_hour: settingsBefore.otp_max_per_hour,
    },
  });
  await browser.close();
}
