// End-to-end check of the stage 3 criterion on the web build of the app:
// sign-in by OTP -> booking -> QR check-in -> the membership balance went down.
// Real phones are checked by hand (see apps/mobile/README.md); this runs in CI-like setups.
//
// Needs: the API with the seed (JOBS_ENABLED=false is fine), OTP_PROVIDER=mock, the API log
// file (mock OTP codes are printed there), and the web build served on APP_URL:
//   EXPO_PUBLIC_API_URL=http://localhost:3000 npx expo export -p web --output-dir dist
//   node e2e/happy-path.mjs --api-log /tmp/api.log [--shots ./shots]
import { readFile } from 'node:fs/promises';
import { mkdir } from 'node:fs/promises';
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
// seed demo tablets, one per branch: the class may land in either, where the hall is free
const KIOSK_TOKENS = process.env.KIOSK_TOKEN
  ? [process.env.KIOSK_TOKEN]
  : ['demo-kiosk-token-change-me', 'demo-kiosk-token-2-change-me'];
const CLIENT = process.env.CLIENT_PHONE ?? '+77010000001'; // seed client with a 12-visit pass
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

async function api(path, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(method !== 'GET' ? { 'Idempotency-Key': crypto.randomUUID() } : {}),
      ...headers,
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

/** A class that starts in 10 minutes, so the QR window is open right after booking. */
async function createSoonSession(ownerToken, userToken) {
  const sessions = await api('/sessions');
  const rooms = [...new Map(sessions.map((s) => [s.room.id, s.room])).values()];
  const trainers = await api('/trainers');
  const startsAt = new Date(Date.now() + 10 * 60_000);
  startsAt.setSeconds(0, 0);
  for (const ct of await api('/class-types'))
    for (const trainer of trainers.filter((t) => t.classTypeIds.includes(ct.id)))
      for (const room of rooms) {
        try {
          const s = await api('/sessions', {
            method: 'POST',
            token: ownerToken,
            body: {
              classTypeId: ct.id,
              trainerId: trainer.id,
              roomId: room.id,
              startsAt: startsAt.toISOString(),
              durationMin: 30,
              capacity: 8,
            },
          });
          const detail = await api(`/sessions/${s.id}`, { token: userToken });
          if (detail.membershipToUse) return detail;
          await api(`/sessions/${s.id}/cancel`, {
            method: 'POST',
            token: ownerToken,
            body: { reason: 'e2e: no fitting pass' },
          });
        } catch (e) {
          if (!String(e.message).includes('SCHEDULE_CONFLICT')) throw e;
        }
      }
  throw new Error('could not create a class in 10 minutes');
}

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: SHOTS ? 2 : 1,
  locale: 'ru-RU',
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
if (SHOTS) await mkdir(SHOTS, { recursive: true });
const shot = async (name) => {
  if (!SHOTS) return;
  await sleep(600);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
const byTestId = (id) => page.getByTestId(id);

const owner = await signInApi(OWNER);
// the client signs in twice (API for the checks, then the app): no resend pause on the test stack
const otpBefore = await api('/settings', { token: owner.accessToken });
await api('/settings', {
  method: 'PATCH',
  token: owner.accessToken,
  body: { otp_resend_sec: 0, otp_max_per_hour: 100 },
});
let created = null;
try {
  const client = await signInApi(CLIENT);
  const before = (await api('/me/memberships', { token: client.accessToken })).find(
    (m) => m.status === 'active',
  );
  const session = await createSoonSession(owner.accessToken, client.accessToken);
  created = session.id;
  step(
    `class «${session.classType.nameRu}» at ${session.startsAt}, pass «${session.membershipToUse.nameRu}»`,
  );

  step('sign in by phone and SMS code');
  await page.goto(APP);
  await byTestId('phone-input').waitFor();
  await shot('01-phone');
  await byTestId('phone-input').fill(CLIENT.slice(2));
  await byTestId('get-code').click();
  await byTestId('code-input').waitFor();
  await byTestId('code-input').fill(await lastOtp(CLIENT));
  await byTestId('next-booking').or(page.getByText('Записей пока нет')).first().waitFor();
  await shot('03-home');

  step('book the class from its card');
  await page.goto(`${APP}/session/${session.id}`);
  await byTestId('book').waitFor();
  await shot('05-session');
  await byTestId('book').click();
  await byTestId('cancel-booking').waitFor();
  step('booked');

  step('home shows the booking and an active QR button');
  await page.goto(APP);
  await byTestId('next-booking').waitFor();
  await page.waitForFunction(() => {
    const b = document.querySelector('[data-testid="home-checkin"]');
    return b && b.getAttribute('aria-disabled') !== 'true';
  });
  await shot('06-home-booked');

  step('scan the kiosk QR');
  let kiosk;
  for (const token of KIOSK_TOKENS) {
    const me = await api('/kiosk/me', { headers: { 'X-Kiosk-Token': token } });
    if (me.branchId === session.branchId) kiosk = token;
  }
  if (!kiosk) throw new Error('no demo tablet in the branch of the class');
  const qr = await api('/kiosk/qr', { headers: { 'X-Kiosk-Token': kiosk } });
  await byTestId('home-checkin').click();
  await byTestId('qr-manual').waitFor();
  await byTestId('qr-manual').fill(qr.token);
  await byTestId('qr-submit').click();
  const success = await byTestId('scan-success').textContent({ timeout: 15_000 });
  await shot('07-scan-success');
  step(`app says: ${success}`);

  const after = (await api('/me/memberships', { token: client.accessToken })).find(
    (m) => m.id === before.id,
  );
  if (after.visitsLeft !== before.visitsLeft - 1)
    throw new Error(`balance: before ${before.visitsLeft}, after ${after.visitsLeft}`);
  step(`balance ${before.visitsLeft} -> ${after.visitsLeft}`);
  if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`);
  console.log('OK');
} catch (e) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/failure.png` });
  throw e;
} finally {
  // free the room and trainer for the next run (the visit comes back as a refund)
  if (created)
    await api(`/sessions/${created}/cancel`, {
      method: 'POST',
      token: owner.accessToken,
      body: { reason: 'e2e cleanup' },
    }).catch(() => undefined);
  await api('/settings', {
    method: 'PATCH',
    token: owner.accessToken,
    body: {
      otp_resend_sec: otpBefore.otp_resend_sec,
      otp_max_per_hour: otpBefore.otp_max_per_hour,
    },
  });
  await browser.close();
}
