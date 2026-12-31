import { type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { AppException } from '../src/common/errors/app-exception.js';
import { loadEnv } from '../src/config/env.js';
import { MobizonOtpSender, otpText } from '../src/modules/auth/mobizon-otp-sender.js';
import { type MockOtpSender, OtpSender } from '../src/modules/auth/otp-sender.js';
import { bootstrapStudio, launchProblems } from '../src/studio/bootstrap-studio.js';
import { CLASS_TYPES, TRAINERS, WEEKLY_TEMPLATE } from '../src/studio/studio-data.js';
import { type TestApp, bootApp, makeUser, nextPhone, setSettings, tokenFor } from './fixtures.js';
import { TEST_QR_KEY, testEnv } from './helpers.js';

// Stage 8: what the app needs to go live. SMS sign-in, the reviewers' sign-in, account deletion
// from the web page, the first start on an empty database.

const REVIEW = { phone: '+77990000001', code: '424242' };
let t: TestApp;
let otp: MockOtpSender;
const http = () => request(t.app.getHttpServer());

beforeAll(async () => {
  process.env.REVIEW_LOGIN_PHONE = REVIEW.phone;
  process.env.REVIEW_LOGIN_CODE = REVIEW.code;
  t = await bootApp();
  otp = t.get(OtpSender) as MockOtpSender;
});
afterAll(async () => {
  delete process.env.REVIEW_LOGIN_PHONE;
  delete process.env.REVIEW_LOGIN_CODE;
  await t?.close();
});

describe('SMS through Mobizon', () => {
  let server: Server;
  let baseUrl = '';
  let answer: { status: number; body: string } = { status: 200, body: '' };
  let seen: Array<{ url: string; body: URLSearchParams }> = [];

  beforeAll(async () => {
    server = createServer(async (req, res) => {
      const parts: Buffer[] = [];
      for await (const c of req) parts.push(c as Buffer);
      seen.push({ url: req.url!, body: new URLSearchParams(Buffer.concat(parts).toString()) });
      if (answer.status === 0) return; // never answers
      res.writeHead(answer.status).end(answer.body);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  beforeEach(() => {
    seen = [];
    answer = {
      status: 200,
      body: JSON.stringify({ code: 0, data: { messageId: '1', status: 2 }, message: '' }),
    };
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });
  const sender = (from?: string) =>
    new MobizonOtpSender({ baseUrl, apiKey: 'kz-key', from, timeoutMs: 300 });

  it('sends the number, the text and the sender name; the key is not in the address', async () => {
    await sender('Elastica').send('+77011234567', '123456');
    expect(seen).toHaveLength(1);
    expect(seen[0]!.url).toBe('/service/Message/SendSmsMessage?output=json&api=v1');
    expect(Object.fromEntries(seen[0]!.body)).toEqual({
      apiKey: 'kz-key',
      recipient: '77011234567',
      text: otpText('123456'),
      from: 'Elastica',
    });
    expect(otpText('123456').length).toBeLessThanOrEqual(70); // one Cyrillic SMS, one price
  });

  it('an error code, a bad answer and silence become SMS_UNAVAILABLE', async () => {
    for (const a of [
      { status: 200, body: JSON.stringify({ code: 1, message: 'bad recipient' }) },
      { status: 502, body: '<html>' },
      { status: 0, body: '' },
    ]) {
      answer = a;
      await expect(sender().send('+77011234567', '123456')).rejects.toMatchObject({
        code: 'SMS_UNAVAILABLE',
      });
    }
  });

  it('does not pay for foreign numbers', async () => {
    await expect(sender().send('+79161234567', '123456')).rejects.toBeInstanceOf(AppException);
    expect(seen).toHaveLength(0);
  });

  it('a failed SMS leaves no code, so she can ask again at once', async () => {
    const phone = nextPhone();
    const send = vi
      .spyOn(otp, 'send')
      .mockRejectedValueOnce(new AppException('SMS_UNAVAILABLE', 'down', 503));
    const r = await http().post('/auth/otp/request').send({ phone }).expect(503);
    expect(r.body.code).toBe('SMS_UNAVAILABLE');
    send.mockRestore();
    await http().post('/auth/otp/request').send({ phone }).expect(200);
  });

  it('caps paid messages per address, behind the proxy too', async () => {
    const restore = await setSettings(t, { otp_max_per_hour_ip: 2 });
    Object.defineProperty(otp, 'paid', { value: true, configurable: true });
    const random = () => `203.${[1, 2, 3].map(() => Math.floor(Math.random() * 250)).join('.')}`;
    const ip = random();
    const ask = (from: string) =>
      http().post('/auth/otp/request').set('X-Forwarded-For', from).send({ phone: nextPhone() });
    try {
      await ask(ip).expect(200);
      await ask(ip).expect(200);
      expect((await ask(ip).expect(429)).body.code).toBe('RATE_LIMITED');
      // a client cannot dodge the cap by sending its own header: Caddy appends the real address
      await ask(`1.2.3.4, ${ip}`).expect(429);
      await ask(random()).expect(200);
    } finally {
      Object.defineProperty(otp, 'paid', { value: false, configurable: true });
      await restore();
    }
  });
});

describe('sign-in of store reviewers', () => {
  const ask = (phone: string) => http().post('/auth/otp/request').send({ phone }).expect(200);
  const enter = (phone: string, code: string) =>
    http().post('/auth/otp/verify').send({ phone, code });

  it('the fixed code works for the one number, as a client, without an SMS', async () => {
    await ask(REVIEW.phone);
    expect(otp.lastCode(REVIEW.phone)).toBeUndefined();
    const r = await enter(REVIEW.phone, REVIEW.code).expect(200);
    expect(r.body.user.roles).toEqual(['client']);
  });

  it('does not work without asking for a code, nor for another number', async () => {
    expect((await enter(REVIEW.phone, REVIEW.code)).body.code).toBe('OTP_EXPIRED');
    const other = nextPhone();
    await ask(other);
    if (otp.lastCode(other) !== REVIEW.code)
      expect((await enter(other, REVIEW.code)).body.code).toBe('OTP_INVALID');
  });

  it('gives nothing when the number belongs to staff', async () => {
    const user = await t.prisma.user.update({
      where: { phone: REVIEW.phone },
      data: { roles: ['client', 'admin'] },
    });
    t.clock.advance(61_000);
    await ask(REVIEW.phone);
    expect(otp.lastCode(REVIEW.phone)).toBeDefined();
    if (otp.lastCode(REVIEW.phone) !== REVIEW.code)
      expect((await enter(REVIEW.phone, REVIEW.code)).body.code).toBe('OTP_INVALID');
    await t.prisma.user.update({ where: { id: user.id }, data: { roles: ['client'] } });
  });
});

describe('environment', () => {
  const env = (extra: NodeJS.ProcessEnv) => loadEnv({ ...testEnv(), ...extra });
  it('refuses half a setup', () => {
    expect(() => env({ OTP_PROVIDER: 'sms' })).toThrow('MOBIZON_API_KEY');
    expect(() => env({ REVIEW_LOGIN_PHONE: REVIEW.phone })).toThrow('REVIEW_LOGIN_CODE');
    expect(
      env({ REVIEW_LOGIN_PHONE: '', REVIEW_LOGIN_CODE: '' }).REVIEW_LOGIN_CODE,
    ).toBeUndefined();
  });
});

describe('account deletion from the web page', () => {
  const code = async (phone: string) => {
    await http().post('/auth/otp/request').send({ phone }).expect(200);
    return otp.lastCode(phone)!;
  };

  it('does the same as deletion in the app', async () => {
    const web = await makeUser(t.prisma);
    const app = await makeUser(t.prisma);
    const phone = web.phone!;
    await http()
      .post('/account/delete')
      .send({ phone, code: await code(phone) })
      .expect(204);
    await http()
      .delete('/me')
      .set('Authorization', `Bearer ${await tokenFor(t, app)}`)
      .expect(204);
    const row = async (id: string) => {
      const {
        id: _i,
        createdAt: _c,
        updatedAt: _u,
        consentPdAt: _p,
        ...rest
      } = await t.prisma.user.findUniqueOrThrow({ where: { id } });
      return rest;
    };
    expect(await row(web.id)).toEqual(await row(app.id));
    expect(await row(web.id)).toMatchObject({ phone: null, firstName: null, lastName: null });
  });

  it('needs the right code, spares staff, and does not tell whether an account exists', async () => {
    const u = await makeUser(t.prisma);
    const good = await code(u.phone!);
    const bad = good === '000000' ? '111111' : '000000';
    await http().post('/account/delete').send({ phone: u.phone, code: bad }).expect(422);
    expect((await t.prisma.user.findUniqueOrThrow({ where: { id: u.id } })).deletedAt).toBeNull();

    const admin = await makeUser(t.prisma, ['client', 'admin']);
    await http()
      .post('/account/delete')
      .send({ phone: admin.phone, code: await code(admin.phone!) })
      .expect(403);

    const unknown = nextPhone();
    await http()
      .post('/account/delete')
      .send({ phone: unknown, code: await code(unknown) })
      .expect(204);
    expect(await t.prisma.user.count({ where: { phone: unknown } })).toBe(0);
  });
});

describe('first start on production', () => {
  it('fills an empty database, and a repeat changes nothing', async () => {
    const { prisma } = t;
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE users, branches, class_types, membership_types, legal_documents, goals CASCADE',
    );
    const opts = { qrEncKey: TEST_QR_KEY, withStudio: true };
    await expect(bootstrapStudio(prisma, { ...opts, owner: null })).rejects.toThrow(
      '--owner-phone',
    );
    expect(await prisma.goal.count()).toBe(0); // all or nothing

    const owner = { phone: nextPhone(), firstName: 'Анна', lastName: 'Сергеева' };
    const first = await bootstrapStudio(prisma, { ...opts, owner });
    expect(first).toMatchObject({
      owner: true,
      branches: 2,
      classTypes: CLASS_TYPES.length,
      trainers: TRAINERS.length,
      templates: WEEKLY_TEMPLATE.reduce((n, w) => n + w.weekdays.length, 0),
    });
    // nothing from the demo: no prices, and nobody but the owner can sign in
    expect(await prisma.membershipType.count()).toBe(0);
    expect(
      (await prisma.user.findMany({ where: { phone: { not: null } } })).map((u) => u.phone),
    ).toEqual([owner.phone]);

    // renamed in the admin: a repeat neither duplicates nor renames back
    const branch = await prisma.branch.findFirstOrThrow();
    await prisma.branch.update({ where: { id: branch.id }, data: { name: 'Новое имя' } });
    const again = await bootstrapStudio(prisma, {
      ...opts,
      owner: { ...owner, phone: nextPhone() },
    });
    expect(again).toEqual({
      owner: false,
      goals: 0,
      branches: 0,
      classTypes: 0,
      trainers: 0,
      templates: 0,
    });
    expect(await prisma.user.count({ where: { roles: { has: 'owner' } } })).toBe(1);

    const problems = await launchProblems(prisma, loadEnv(testEnv()));
    expect(problems.join('\n')).toContain('политика конфиденциальности');
    expect(problems.join('\n')).toContain('OTP_PROVIDER=mock');
  });
});
