// Screenshots for App Store (1320 × 2868) and Google Play (1080 × 2160), in Russian and Kazakh,
// from the web build of the app with the demo data. Prices are left out: the seed's are not real.
// Needs the same stack as e2e/happy-path.mjs, right after `pnpm db:seed`:
//   node scripts/store-screenshots.mjs --api-log /tmp/api.log [--out store/screenshots]
import { mkdir, readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const API = process.env.API_URL ?? 'http://localhost:3000';
const APP = process.env.APP_URL ?? 'http://localhost:8081';
const LOG = arg('--api-log');
const OUT = arg('--out', new URL('../store/screenshots', import.meta.url).pathname);
if (!LOG) throw new Error('--api-log <file> is required (mock OTP codes are read from it)');
const CLIENT = '+77010000001';
const SIZES = {
  ios: { width: 440, height: 956 },
  android: { width: 360, height: 720 },
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function code(phone) {
  const log = await readFile(LOG, 'utf8');
  return log
    .split('\n')
    .filter((l) => l.includes(`OTP for ${phone.slice(0, 4)}***${phone.slice(-2)}`))
    .at(-1)
    .match(/: (\d{6})/)[1];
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
async function signIn(phone) {
  await api('/auth/otp/request', { method: 'POST', body: { phone } });
  return api('/auth/otp/verify', { method: 'POST', body: { phone, code: await code(phone) } });
}

const owner = await signIn('+77000000001');
const before = await api('/settings', { token: owner.accessToken });
const patch = (body) => api('/settings', { method: 'PATCH', token: owner.accessToken, body });
await patch({ otp_resend_sec: 0, otp_max_per_hour: 100 });
const browser = await chromium.launch();
try {
  const client = await signIn(CLIENT);
  const token = client.accessToken;
  // a class for the card and one booking for Home
  const pick = async (skip = []) => {
    for (const s of await api('/sessions', { token })) {
      if (skip.includes(s.id) || new Date(s.startsAt) < Date.now() + 26 * 3_600_000) continue;
      if (!/Stretching|Здоровая/.test(s.classType.nameRu) || s.free < 3) continue;
      const d = await api(`/sessions/${s.id}`, { token });
      if (d.membershipToUse && !d.myBookingId) return d;
    }
    throw new Error('no class to show');
  };
  if (!(await api('/me/bookings?scope=upcoming', { token })).length)
    await api('/bookings', { method: 'POST', token, body: { sessionId: (await pick()).id } });
  const card = await pick();

  for (const locale of ['ru', 'kk']) {
    await api('/me', { method: 'PATCH', token, body: { locale, marketingConsent: true } });
    const ctx = await browser.newContext({
      viewport: SIZES.ios,
      deviceScaleFactor: 3,
      locale: locale === 'kk' ? 'kk-KZ' : 'ru-RU',
      timezoneId: 'Asia/Almaty',
    });
    const page = await ctx.newPage();
    // the demo banner has a made-up price and no picture
    await page.route(/\/banners(\?|$)/, (r) =>
      r.fulfill({ json: [], headers: { 'Access-Control-Allow-Origin': '*' } }),
    );
    await page.goto(APP);
    await page.getByTestId('phone-input').fill(CLIENT.slice(2));
    await page.getByTestId('get-code').click();
    await page.getByTestId('code-input').waitFor();
    await page.getByTestId('code-input').fill(await code(CLIENT));
    await page.getByTestId('next-booking').first().waitFor();
    for (const [device, viewport] of Object.entries(SIZES)) {
      await page.setViewportSize(viewport);
      const dir = `${OUT}/${device}-${locale}`;
      await mkdir(dir, { recursive: true });
      for (const [name, path] of [
        ['1-home', '/'],
        ['2-schedule', '/schedule'],
        ['3-class', `/session/${card.id}`],
        ['4-memberships', '/memberships'],
        ['5-profile', '/profile'],
      ]) {
        await page.goto(`${APP}${path}`);
        await page.waitForLoadState('networkidle');
        await sleep(700);
        await page.screenshot({ path: `${dir}/${name}.png` });
      }
    }
    await ctx.close();
  }
} finally {
  await browser.close();
  await patch({ otp_resend_sec: before.otp_resend_sec, otp_max_per_hour: before.otp_max_per_hour });
}
