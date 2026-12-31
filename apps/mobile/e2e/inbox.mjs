// End-to-end check of stage 7 on the web build of the app: a client agrees to news on Home, the
// studio sends a mailing, the client sees it under the bell, opens its link, reads the banner and
// switches the news off again.
//
// Needs the same stack as happy-path.mjs, but with JOBS_ENABLED=true (the mailing is sent by a
// background job) and outside quiet hours (22:00–09:00 of the studio):
//   node e2e/inbox.mjs --api-log /tmp/api.log [--shots ./shots]
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const API = process.env.API_URL ?? 'http://localhost:3000';
const APP = process.env.APP_URL ?? 'http://localhost:8081';
const LOG = arg('api-log');
const SHOTS = arg('shots');
const OWNER = '+77000000001';
if (!LOG) throw new Error('--api-log <file> is required (mock OTP codes are read from it)');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const step = (s) => console.log(`- ${s}`);

async function otp(phone) {
  const mask = `OTP for ${phone.slice(0, 4)}***${phone.slice(-2)}`;
  for (let i = 0; i < 40; i++) {
    const line = (await readFile(LOG, 'utf8')).split('\n').findLast((l) => l.includes(mask));
    const m = line?.match(/: (\d{6})/);
    if (m) return m[1];
    await sleep(250);
  }
  throw new Error(`no OTP in ${LOG}`);
}

async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text}`);
  return text ? JSON.parse(text) : undefined;
}

await api('/auth/otp/request', { method: 'POST', body: { phone: OWNER } });
await sleep(500);
const { accessToken: token } = await api('/auth/otp/verify', {
  method: 'POST',
  body: { phone: OWNER, code: await otp(OWNER) },
});

const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: SHOTS ? 2 : 1,
    locale: 'ru-RU',
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (SHOTS) await mkdir(SHOTS, { recursive: true });
  const shot = async (name) => {
    if (!SHOTS) return;
    await sleep(600);
    await page.screenshot({ path: `${SHOTS}/${name}.png` });
  };
  const id = (testId) => page.getByTestId(testId).filter({ visible: true });

  step('a new client signs up without agreeing to news');
  const phone = `+7709${String(Date.now()).slice(-7)}`;
  await page.goto(`${APP}/phone`);
  await id('phone-input').fill(phone.slice(2));
  await id('get-code').click();
  await id('code-input').waitFor();
  await sleep(500);
  await id('code-input').fill(await otp(phone));
  await id('first-name').fill('Дана');
  await id('last-name').fill('Новостная');
  await id('consent-pd').click();
  await id('consent-rules').click();
  await shot('app-onboarding');
  await id('onboarding-continue').click();
  await page.waitForURL('**/goals**');
  await page.goto(APP);
  await id('home-inbox').waitFor();
  assert.equal(await id('marketing-card').count(), 0, 'she answered at sign-up, no card');

  step('switches the news on in the profile');
  await page.goto(`${APP}/profile/notifications`);
  await id('marketing-switch').click();
  await sleep(700);
  await shot('app-notification-settings');

  step('the studio sends a mailing');
  const c = await api('/admin/campaigns', {
    method: 'POST',
    token,
    body: {
      titleRu: 'Скидка 20% на растяжку',
      titleKk: 'Созылуға 20% жеңілдік',
      bodyRu: 'До воскресенья абонемент на 8 занятий дешевле. Ждём вас в студии!',
      bodyKk: 'Жексенбіге дейін 8 сабаққа абонемент арзан. Студияда күтеміз!',
      link: 'app:catalog',
      segment: { kind: 'all' },
      branchId: null,
    },
  });
  await api(`/admin/campaigns/${c.id}/send`, { method: 'POST', token });
  for (let i = 0; ; i++) {
    const { status } = await api(`/admin/campaigns/${c.id}`, { token });
    if (status === 'sent') break;
    if (i > 45) throw new Error(`the mailing is still «${status}» (JOBS_ENABLED? quiet hours?)`);
    await sleep(2000);
  }

  step('the bell shows it, the inbox has the full text, the link opens the catalog');
  await page.goto(APP);
  await page.getByLabel('Уведомления. Непрочитанных: 1').waitFor();
  await shot('app-home-bell');
  await id('home-inbox').click();
  await id('notification-marketing').getByText('Ждём вас в студии!').waitFor();
  await id('notification-marketing').getByText('Новое').waitFor();
  await shot('app-inbox');
  await id('notification-marketing').click();
  await page.waitForURL('**/memberships?tab=catalog');
  const stats = (await api(`/admin/campaigns/${c.id}`, { token })).stats;
  assert.ok(stats.opened >= 1, 'the studio sees that it was read');

  step('the banner opens the catalog too');
  await page.goto(APP);
  await page.getByLabel('Уведомления', { exact: true }).waitFor(); // nothing unread
  const banner = id('banner').first();
  await banner.scrollIntoViewIfNeeded();
  await banner.click();
  await page.waitForURL('**/memberships?tab=catalog');

  step('switches the news off: she is out of the audience');
  const audience = () =>
    api('/admin/campaigns/audience', {
      method: 'POST',
      token,
      body: { segment: { kind: 'all' }, branchId: null },
    });
  const before = await audience();
  await page.goto(`${APP}/profile/notifications`);
  await id('marketing-switch').click();
  await sleep(700);
  assert.equal((await audience()).consented, before.consented - 1);

  if (process.env.UNANSWERED_PHONE) {
    step('a client who has never answered sees the question on Home once');
    const other = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: SHOTS ? 2 : 1,
      colorScheme: 'dark',
    });
    const p = await other.newPage();
    const known = process.env.UNANSWERED_PHONE;
    await p.goto(`${APP}/phone`);
    await p.getByTestId('phone-input').fill(known.slice(2));
    await p.getByTestId('get-code').click();
    await p.getByTestId('code-input').waitFor();
    await sleep(500);
    await p.getByTestId('code-input').fill(await otp(known));
    await p.getByTestId('marketing-card').scrollIntoViewIfNeeded();
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/app-home-question-dark.png` });
    await p.getByTestId('marketing-no').click();
    await p.getByTestId('marketing-card').waitFor({ state: 'detached' });
    await p.reload();
    await p.getByTestId('home-inbox').waitFor();
    assert.equal(await p.getByTestId('marketing-card').count(), 0);
  }
  assert.deepEqual(errors, []);
  console.log('OK');
} finally {
  await browser.close();
}
