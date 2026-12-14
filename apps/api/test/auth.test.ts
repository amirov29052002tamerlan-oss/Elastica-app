import request from 'supertest';
import { NotificationsService } from '../src/modules/notifications/notifications.service.js';
import { type MockOtpSender, OtpSender } from '../src/modules/auth/otp-sender.js';
import { ttlSeconds } from '../src/modules/auth/tokens.service.js';
import {
  HOUR,
  MIN,
  type TestApp,
  bootApp,
  makeUser,
  nextPhone,
  setSettings,
  tokenFor,
} from './fixtures.js';

let t: TestApp;
let otp: MockOtpSender;
const http = () => request(t.app.getHttpServer());

beforeAll(async () => {
  t = await bootApp();
  otp = t.get(OtpSender) as MockOtpSender;
});

afterAll(async () => {
  await t?.close();
});

async function signIn(phone = nextPhone()) {
  await http().post('/auth/otp/request').send({ phone }).expect(200);
  const code = otp.lastCode(phone)!;
  const res = await http().post('/auth/otp/verify').send({ phone, code }).expect(200);
  return { phone, ...res.body } as {
    phone: string;
    accessToken: string;
    refreshToken: string;
    user: { id: string; profileComplete: boolean; roles: string[] };
  };
}

describe('OTP sign-in', () => {
  it('creates a new client on first sign-in, with an incomplete profile', async () => {
    const r = await signIn();
    expect(r.user).toMatchObject({ roles: ['client'], profileComplete: false });
    expect(r.accessToken).toBeTruthy();
    const me = await http().get('/me').set('Authorization', `Bearer ${r.accessToken}`).expect(200);
    expect(me.body.phone).toBe(r.phone);
  });

  it('signs an existing (imported) client into her profile', async () => {
    const existing = await makeUser(t.prisma, ['client', 'admin']);
    const r = await signIn(existing.phone!);
    expect(r.user).toMatchObject({ id: existing.id, profileComplete: true });
    expect(r.user.roles).toContain('admin');
  });

  it('rejects a wrong code and counts attempts', async () => {
    const phone = nextPhone();
    await http().post('/auth/otp/request').send({ phone }).expect(200);
    const wrong = otp.lastCode(phone) === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) {
      const r = await http().post('/auth/otp/verify').send({ phone, code: wrong });
      expect(r.body.code).toBe('OTP_INVALID');
    }
    const r = await http()
      .post('/auth/otp/verify')
      .send({ phone, code: otp.lastCode(phone) })
      .expect(429);
    expect(r.body.code).toBe('OTP_TOO_MANY_ATTEMPTS');
  });

  it('rejects an expired or used code', async () => {
    const phone = nextPhone();
    await http().post('/auth/otp/request').send({ phone }).expect(200);
    const code = otp.lastCode(phone)!;
    t.clock.advance(6 * MIN);
    try {
      expect((await http().post('/auth/otp/verify').send({ phone, code })).body.code).toBe(
        'OTP_EXPIRED',
      );
    } finally {
      t.clock.advance(-6 * MIN);
    }
    const p2 = nextPhone();
    await http().post('/auth/otp/request').send({ phone: p2 }).expect(200);
    const c2 = otp.lastCode(p2)!;
    await http().post('/auth/otp/verify').send({ phone: p2, code: c2 }).expect(200);
    expect((await http().post('/auth/otp/verify').send({ phone: p2, code: c2 })).body.code).toBe(
      'OTP_EXPIRED',
    );
  });

  it('limits resending and codes per hour', async () => {
    const restore = await setSettings(t, { otp_max_per_hour: 2 });
    try {
      const phone = nextPhone();
      await http().post('/auth/otp/request').send({ phone }).expect(200);
      const again = await http().post('/auth/otp/request').send({ phone }).expect(429);
      expect(again.body).toMatchObject({ code: 'RATE_LIMITED', details: { retryAfterSec: 60 } });
      t.clock.advance(61_000);
      await http().post('/auth/otp/request').send({ phone }).expect(200);
      t.clock.advance(61_000);
      const third = await http().post('/auth/otp/request').send({ phone }).expect(429);
      expect(third.body.code).toBe('RATE_LIMITED');
      t.clock.advance(HOUR);
      await http().post('/auth/otp/request').send({ phone }).expect(200);
      t.clock.advance(-HOUR - 122_000);
    } finally {
      await restore();
    }
  });

  it('validates the phone format', async () => {
    const r = await http().post('/auth/otp/request').send({ phone: '87011234567' }).expect(400);
    expect(r.body.code).toBe('VALIDATION_FAILED');
  });

  it('refuses a blocked account', async () => {
    const blocked = await makeUser(t.prisma, ['client'], { isBlocked: true });
    await http().post('/auth/otp/request').send({ phone: blocked.phone }).expect(200);
    const r = await http()
      .post('/auth/otp/verify')
      .send({ phone: blocked.phone, code: otp.lastCode(blocked.phone!) })
      .expect(403);
    expect(r.body.code).toBe('ACCOUNT_BLOCKED');
  });
});

describe('refresh tokens', () => {
  it('rotate on every use; a reused token revokes the whole chain', async () => {
    const r = await signIn();
    const r2 = await http()
      .post('/auth/refresh')
      .send({ refreshToken: r.refreshToken })
      .expect(200);
    expect(r2.body.refreshToken).not.toBe(r.refreshToken);
    expect(r2.body.user.id).toBe(r.user.id);
    // reuse of the old one: theft suspected, both stop working
    const reuse = await http()
      .post('/auth/refresh')
      .send({ refreshToken: r.refreshToken })
      .expect(401);
    expect(reuse.body.code).toBe('UNAUTHORIZED');
    await http().post('/auth/refresh').send({ refreshToken: r2.body.refreshToken }).expect(401);
  });

  it('logout revokes the token; unknown and expired tokens are refused', async () => {
    const r = await signIn();
    await http().post('/auth/logout').send({ refreshToken: r.refreshToken }).expect(204);
    await http().post('/auth/refresh').send({ refreshToken: r.refreshToken }).expect(401);
    await http()
      .post('/auth/refresh')
      .send({ refreshToken: 'x'.repeat(43) })
      .expect(401);

    const r3 = await signIn();
    t.clock.advance(31 * 24 * HOUR);
    try {
      await http().post('/auth/refresh').send({ refreshToken: r3.refreshToken }).expect(401);
    } finally {
      t.clock.advance(-31 * 24 * HOUR);
    }
  });

  it('a blocked user cannot refresh', async () => {
    const r = await signIn();
    await t.prisma.user.update({ where: { id: r.user.id }, data: { isBlocked: true } });
    const res = await http()
      .post('/auth/refresh')
      .send({ refreshToken: r.refreshToken })
      .expect(403);
    expect(res.body.code).toBe('ACCOUNT_BLOCKED');
  });

  it('parses TTLs', () => {
    expect(ttlSeconds('15m')).toBe(900);
    expect(ttlSeconds('900')).toBe(900);
    expect(ttlSeconds('1h')).toBe(3600);
    expect(() => ttlSeconds('soon')).toThrow();
  });
});

describe('profile', () => {
  it('first-login form: name, consent with version, goals', async () => {
    for (const [code, sort] of [
      ['flexibility', 1],
      ['posture', 2],
    ] as const) {
      await t.prisma.goal.upsert({
        where: { code },
        create: { code, nameRu: code, nameKk: code, sort },
        update: {},
      });
    }
    const r = await signIn();
    const auth = `Bearer ${r.accessToken}`;
    const goals = await http().get('/goals').expect(200);
    const codes = goals.body.map((g: { code: string }) => g.code);
    expect(codes).toEqual(expect.arrayContaining(['flexibility', 'posture']));
    const me = await http()
      .patch('/me')
      .set('Authorization', auth)
      .send({
        firstName: 'Айгерим',
        lastName: 'Сәрсенова',
        birthDate: '1995-03-08',
        locale: 'kk',
        consentPdVersion: '2026-12',
        rulesVersion: '2026-12',
        goals: ['posture', 'flexibility'],
      })
      .expect(200);
    expect(me.body).toMatchObject({
      firstName: 'Айгерим',
      lastName: 'Сәрсенова',
      birthDate: '1995-03-08',
      locale: 'kk',
      consentPdVersion: '2026-12',
      goals: ['flexibility', 'posture'],
      profileComplete: true,
    });
    const bad = await http()
      .patch('/me')
      .set('Authorization', auth)
      .send({ goals: ['flying'] })
      .expect(400);
    expect(bad.body.code).toBe('VALIDATION_FAILED');
    await http()
      .patch('/me')
      .set('Authorization', auth)
      .send({ birthDate: null, goals: [] })
      .expect(200);
    await http()
      .patch('/me')
      .set('Authorization', auth)
      .send({ roles: ['owner'] })
      .expect(400);
  });

  it('records the notification channel and reads notifications', async () => {
    const user = await makeUser(t.prisma);
    const auth = `Bearer ${await tokenFor(t, user)}`;
    await http()
      .post('/me/push-tokens')
      .set('Authorization', auth)
      .send({ token: 'ExponentPushToken[test-123456]', platform: 'ios' })
      .expect(204);
    const n = await t.prisma.notification.create({
      data: { userId: user.id, type: 'reminder', title: 't', body: 'b' },
    });
    const list = await http().get('/me/notifications').set('Authorization', auth).expect(200);
    expect(list.body[0].id).toBe(n.id);
    await http().post(`/me/notifications/${n.id}/read`).set('Authorization', auth).expect(204);
    expect(
      (await t.prisma.notification.findUniqueOrThrow({ where: { id: n.id } })).readAt,
    ).not.toBeNull();

    // pushes go to registered devices in the user's language
    await t.prisma.user.update({ where: { id: user.id }, data: { locale: 'kk' } });
    await t
      .get(NotificationsService)
      .send([{ userId: user.id, type: 'visits_left_low', params: { left: 2 } }]);
    const pushed = t.push.sent.at(-1)!;
    expect(pushed).toMatchObject({
      tokens: ['ExponentPushToken[test-123456]'],
      title: 'Абонемент аяқталуда',
    });
    expect(pushed.body).toContain('2');
    const stored = await t.prisma.notification.findFirstOrThrow({
      where: { userId: user.id, type: 'visits_left_low' },
    });
    expect(stored.sentAt).not.toBeNull();
  });
});

describe('roles are checked on the server', () => {
  it('401 without a token, 401 with a garbage token, 403 for the wrong role', async () => {
    await http().get('/me').expect(401);
    await http().get('/me').set('Authorization', 'Bearer nope').expect(401);
    const client = await makeUser(t.prisma);
    const r = await http()
      .get('/settings')
      .set('Authorization', `Bearer ${await tokenFor(t, client)}`)
      .expect(403);
    expect(r.body.code).toBe('FORBIDDEN');
  });

  it('owner passes admin checks', async () => {
    const owner = await makeUser(t.prisma, ['owner']);
    await http()
      .get('/settings')
      .set('Authorization', `Bearer ${await tokenFor(t, owner)}`)
      .expect(200);
  });
});
