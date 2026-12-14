import request from 'supertest';
import type { Redis } from 'ioredis';
import { REDIS } from '../src/common/redis/redis.module.js';
import { BookingsService } from '../src/modules/bookings/bookings.service.js';
import { KioskService } from '../src/modules/checkins/kiosk.service.js';
import {
  DAY,
  HOUR,
  MIN,
  type TestApp,
  type World,
  bootApp,
  expectBalancesMatchLedger,
  giveMembership,
  makeKiosk,
  makeUser,
  makeWorld,
  setSettings,
  tokenFor,
} from './fixtures.js';

let t: TestApp;
let w: World;
let kiosk: Awaited<ReturnType<typeof makeKiosk>>;
let bookings: BookingsService;
let kiosks: KioskService;

beforeAll(async () => {
  t = await bootApp();
  w = await makeWorld(t);
  kiosk = await makeKiosk(t, w.branch.id);
  bookings = t.get(BookingsService);
  kiosks = t.get(KioskService);
});

afterAll(async () => {
  await t?.close();
});

const http = () => request(t.app.getHttpServer());

/** The QR shown on the kiosk right now (fake clock). */
async function qr(device = kiosk.device) {
  return (
    await kiosks.issueQr({ deviceId: device.id, branchId: device.branchId, name: device.name })
  ).token;
}

async function client(typeId = w.types.p8.id) {
  const user = await makeUser(t.prisma);
  const m = await giveMembership(t, user.id, typeId);
  return { user, m, token: await tokenFor(t, user) };
}

const book = (userId: string, sessionId: string) =>
  bookings.book({ userId, sessionId, source: 'app', actorId: userId });

const scan = (accessToken: string, body: Record<string, unknown>) =>
  http().post('/checkins/scan').set('Authorization', `Bearer ${accessToken}`).send(body);

/** A client booked on a class starting `inMs` from now. */
async function booked(inMs = 20 * MIN, typeId?: string) {
  const c = await client(typeId);
  const session = await w.session(inMs);
  const booking = await book(c.user.id, session.id);
  return { ...c, session, booking };
}

async function trainerUserOf(sessionId: string) {
  const s = await t.prisma.classSession.findUniqueOrThrow({
    where: { id: sessionId },
    include: { trainer: { include: { user: true } } },
  });
  return s.trainer.user;
}

describe('POST /checkins/scan: success', () => {
  it('marks attended, debits the visit, writes a check-in and returns the balance', async () => {
    const { user, m, token, session, booking } = await booked();
    const res = await scan(token, { token: await qr() });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      bookingId: booking.id,
      method: 'qr',
      session: { id: session.id, classTypeNameRu: 'Стретчинг' },
      membership: { id: m.id, visitsTotal: 8, visitsLeft: 7, reserved: 0 },
    });
    const b = await t.prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
      include: { checkin: true },
    });
    expect(b.status).toBe('attended');
    expect(b.checkin).toMatchObject({
      userId: user.id,
      branchId: w.branch.id,
      deviceId: kiosk.device.id,
      method: 'qr',
      staffId: null,
    });
    const ops = await t.prisma.membershipLedger.findMany({
      where: { bookingId: booking.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(ops.map((o) => o.op)).toEqual(['reserve', 'debit']);
    await expectBalancesMatchLedger(t.prisma);
  });

  it('works from 30 minutes before the start until 15 minutes after', async () => {
    const saved = t.clock.now();
    const early = await booked(40 * MIN);
    const late = await booked(40 * MIN);
    try {
      t.clock.set(new Date(early.session.startsAt.getTime() - 30 * MIN));
      expect((await scan(early.token, { token: await qr() })).status).toBe(200);
      t.clock.set(new Date(late.session.startsAt.getTime() + 15 * MIN));
      expect((await scan(late.token, { token: await qr() })).status).toBe(200);
    } finally {
      t.clock.set(saved);
    }
  });

  it('activates a membership bought "from the first visit", from the class start', async () => {
    const { m, token, session } = await booked(10 * MIN, w.types.firstVisit.id);
    expect(m.status).toBe('pending_activation');
    expect((await scan(token, { token: await qr() })).status).toBe(200);
    const after = await t.prisma.membership.findUniqueOrThrow({ where: { id: m.id } });
    expect(after.status).toBe('active');
    expect(after.startsAt).toEqual(session.startsAt);
    expect(after.visitsLeft).toBe(7);
  });

  it('keeps an unlimited membership unlimited', async () => {
    const { token } = await booked(5 * MIN, w.types.unlim.id);
    const res = await scan(token, { token: await qr() });
    expect(res.status).toBe(200);
    expect(res.body.membership).toMatchObject({ visitsTotal: null, visitsLeft: null, reserved: 0 });
  });

  it('two classes in a row: the closer one first, the other with a second scan', async () => {
    const c = await client();
    const first = await w.session(20 * MIN);
    const second = await w.session(40 * MIN);
    const b1 = await book(c.user.id, first.id);
    const b2 = await book(c.user.id, second.id);
    t.clock.advance(25 * MIN); // first started 5 min ago, second in 15 min
    try {
      const r1 = await scan(c.token, { token: await qr() });
      expect(r1.body.bookingId).toBe(b1.id);
      const r2 = await scan(c.token, { token: await qr() });
      expect(r2.status).toBe(200);
      expect(r2.body.bookingId).toBe(b2.id);
      expect(r2.body.membership.visitsLeft).toBe(6);
    } finally {
      t.clock.advance(-25 * MIN);
    }
  });
});

describe('POST /checkins/scan: errors, in the order of the spec', () => {
  it('QR_EXPIRED: a token older than 60 s (59 s still works)', async () => {
    const a = await booked();
    const b = await booked();
    const code = await qr();
    t.clock.advance(59_000);
    expect((await scan(a.token, { token: code })).status).toBe(200);
    t.clock.advance(2_000);
    const res = await scan(b.token, { token: code });
    t.clock.advance(-61_000);
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('QR_EXPIRED');
  });

  it('QR_INVALID: garbage, a forged signature, a revoked or foreign device', async () => {
    const { token } = await booked();
    const good = await qr();
    const forged = `${good.slice(0, -3)}${good.endsWith('aaa') ? 'bbb' : 'aaa'}`;
    for (const bad of ['hello-hello-hello', forged, good.replace('EK1', 'EK2')]) {
      const res = await scan(token, { token: bad });
      expect(res.body.code).toBe('QR_INVALID');
    }
    const other = await makeKiosk(t, w.branch.id);
    const otherToken = await qr(other.device);
    await t.prisma.kioskDevice.update({
      where: { id: other.device.id },
      data: { isActive: false },
    });
    expect((await scan(token, { token: otherToken })).body.code).toBe('QR_INVALID');
    // still not checked in
    expect((await scan(token, { token: await qr() })).status).toBe(200);
  });

  it('NO_BOOKING, with classes starting soon that still have seats', async () => {
    const { token } = await client();
    const own = await makeWorld(t);
    const ownKiosk = await makeKiosk(t, own.branch.id);
    const open = await own.session(25 * MIN, { capacity: 3 });
    await own.session(25 * MIN, { capacity: 1, status: 'cancelled' });
    const res = await scan(token, { token: await qr(ownKiosk.device) });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('NO_BOOKING');
    expect(res.body.details.bookable).toEqual([
      expect.objectContaining({ sessionId: open.id, free: 3, classTypeNameRu: 'Стретчинг' }),
    ]);
  });

  it('NO_BOOKING for a booking in another branch', async () => {
    const other = await makeWorld(t);
    const otherKiosk = await makeKiosk(t, other.branch.id);
    const { token } = await booked();
    const res = await scan(token, { token: await qr(otherKiosk.device) });
    expect(res.body.code).toBe('NO_BOOKING');
  });

  it('CHECKIN_TOO_EARLY with the minutes until the window opens', async () => {
    const { token, session } = await booked(2 * HOUR);
    const res = await scan(token, { token: await qr() });
    expect(res.body.code).toBe('CHECKIN_TOO_EARLY');
    expect(res.body.details).toMatchObject({ sessionId: session.id, openMin: 30 });
    expect(res.body.details.opensInMin).toBeGreaterThanOrEqual(90);
  });

  it('CHECKIN_CLOSED more than 15 minutes after the start', async () => {
    const { token, session } = await booked(10 * MIN);
    t.clock.advance(26 * MIN);
    try {
      const res = await scan(token, { token: await qr() });
      expect(res.body.code).toBe('CHECKIN_CLOSED');
      expect(res.body.details.sessionId).toBe(session.id);
    } finally {
      t.clock.advance(-26 * MIN);
    }
  });

  it('ALREADY_CHECKED_IN: a second scan does not debit twice', async () => {
    const { token, m, booking } = await booked();
    expect((await scan(token, { token: await qr() })).status).toBe(200);
    const again = await scan(token, { token: await qr() });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('ALREADY_CHECKED_IN');
    expect(
      await t.prisma.membershipLedger.count({ where: { bookingId: booking.id, op: 'debit' } }),
    ).toBe(1);
    expect((await t.prisma.membership.findUniqueOrThrow({ where: { id: m.id } })).visitsLeft).toBe(
      7,
    );
  });

  it('10 parallel scans of one client: one check-in, one debit', async () => {
    const { token, m, booking } = await booked();
    const code = await qr();
    const results = await Promise.all(
      Array.from({ length: 10 }, () => scan(token, { token: code })),
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.body.code === 'ALREADY_CHECKED_IN')).toHaveLength(9);
    expect(await t.prisma.checkin.count({ where: { bookingId: booking.id } })).toBe(1);
    expect((await t.prisma.membership.findUniqueOrThrow({ where: { id: m.id } })).visitsLeft).toBe(
      7,
    );
    await expectBalancesMatchLedger(t.prisma);
  });

  it('MEMBERSHIP_FROZEN when the class falls in the freeze', async () => {
    const { token, m } = await booked();
    const now = t.clock.now();
    await t.prisma.membership.update({
      where: { id: m.id },
      data: {
        status: 'frozen',
        frozenFrom: new Date(now.getTime() - DAY),
        frozenUntil: new Date(now.getTime() + 5 * DAY),
      },
    });
    const res = await scan(token, { token: await qr() });
    expect(res.body.code).toBe('MEMBERSHIP_FROZEN');
  });

  it('MEMBERSHIP_EXPIRED when the class is after the end of the membership', async () => {
    const { token, m } = await booked();
    await t.prisma.membership.update({
      where: { id: m.id },
      data: { expiresAt: new Date(t.clock.now().getTime() + 5 * MIN) },
    });
    expect((await scan(token, { token: await qr() })).body.code).toBe('MEMBERSHIP_EXPIRED');
    await t.prisma.membership.update({ where: { id: m.id }, data: { status: 'cancelled' } });
    expect((await scan(token, { token: await qr() })).body.code).toBe('MEMBERSHIP_EXPIRED');
  });

  it('RATE_LIMITED after checkin_rate_limit_per_min scans a minute', async () => {
    const restore = await setSettings(t, { checkin_rate_limit_per_min: 3 });
    try {
      const { token } = await client();
      for (let i = 0; i < 3; i++) {
        expect((await scan(token, { token: 'not-a-qr-code' })).body.code).toBe('QR_INVALID');
      }
      const res = await scan(token, { token: 'not-a-qr-code' });
      expect(res.status).toBe(429);
      expect(res.body.code).toBe('RATE_LIMITED');
      expect(res.body.details.retryAfterSec).toBeGreaterThan(0);
    } finally {
      await restore();
    }
  });

  it('OUT_OF_GEOFENCE when the location check is on', async () => {
    const studio = { lat: 43.238949, lng: 76.889709 };
    await t.prisma.branch.update({ where: { id: w.branch.id }, data: studio });
    const restore = await setSettings(t, { geo_check_enabled: true, geo_radius_m: 200 });
    try {
      const { token } = await booked();
      const none = await scan(token, { token: await qr() });
      expect(none.body).toMatchObject({
        code: 'OUT_OF_GEOFENCE',
        details: { reason: 'location_required' },
      });
      const far = await scan(token, { token: await qr(), lat: studio.lat + 0.01, lng: studio.lng });
      expect(far.body).toMatchObject({ code: 'OUT_OF_GEOFENCE', details: { reason: 'too_far' } });
      const near = await scan(token, {
        token: await qr(),
        lat: studio.lat + 0.001,
        lng: studio.lng,
      });
      expect(near.status).toBe(200);
    } finally {
      await restore();
      await t.prisma.branch.update({ where: { id: w.branch.id }, data: { lat: null, lng: null } });
    }
  });

  it('VALIDATION_FAILED without a token; UNAUTHORIZED without sign-in', async () => {
    const { token } = await client();
    expect((await scan(token, {})).body.code).toBe('VALIDATION_FAILED');
    expect(
      (
        await http()
          .post('/checkins/scan')
          .send({ token: await qr() })
      ).status,
    ).toBe(401);
  });
});

describe('manual check-in, undo and roster', () => {
  it('the class trainer marks by hand (method manual, staff recorded, audited)', async () => {
    const { session, booking, m } = await booked(3 * HOUR);
    const trainer = await trainerUserOf(session.id);
    const res = await http()
      .post(`/bookings/${booking.id}/checkin`)
      .set('Authorization', `Bearer ${await tokenFor(t, trainer)}`)
      .send({});
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ method: 'manual', membership: { id: m.id, visitsLeft: 7 } });
    const c = await t.prisma.checkin.findUniqueOrThrow({ where: { bookingId: booking.id } });
    expect(c).toMatchObject({ method: 'manual', staffId: trainer.id, deviceId: null });
    expect(
      await t.prisma.auditLog.count({ where: { entityId: booking.id, action: 'checkin_manual' } }),
    ).toBe(1);
  });

  it('another trainer and a client cannot mark', async () => {
    const { booking, token } = await booked();
    const stranger = await makeUser(t.prisma, ['trainer']);
    const r1 = await http()
      .post(`/bookings/${booking.id}/checkin`)
      .set('Authorization', `Bearer ${await tokenFor(t, stranger)}`)
      .send({});
    expect(r1.status).toBe(403);
    const r2 = await http()
      .post(`/bookings/${booking.id}/checkin`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(r2.status).toBe(403);
  });

  it('a no-show is marked attended only with a reason and is not debited twice', async () => {
    const { booking, m, session } = await booked(10 * MIN);
    t.clock.advance(2 * HOUR);
    try {
      expect(await bookings.markNoShows()).toBeGreaterThanOrEqual(1);
    } finally {
      t.clock.advance(-2 * HOUR);
    }
    expect((await t.prisma.membership.findUniqueOrThrow({ where: { id: m.id } })).visitsLeft).toBe(
      7,
    );
    const admin = await makeUser(t.prisma, ['admin']);
    const auth = `Bearer ${await tokenFor(t, admin)}`;
    const noReason = await http()
      .post(`/bookings/${booking.id}/checkin`)
      .set('Authorization', auth)
      .send({});
    expect(noReason.body.code).toBe('VALIDATION_FAILED');
    const ok = await http()
      .post(`/bookings/${booking.id}/checkin`)
      .set('Authorization', auth)
      .send({ reason: 'Пришла, телефон сел' });
    expect(ok.status).toBe(200);
    expect(ok.body.membership.visitsLeft).toBe(7);
    expect(
      await t.prisma.membershipLedger.count({ where: { bookingId: booking.id, op: 'debit' } }),
    ).toBe(1);
    expect(session.id).toBe(ok.body.session.id);
    await expectBalancesMatchLedger(t.prisma);
  });

  it('a no-show that was released (no_show_burns off) is debited on manual check-in', async () => {
    const restore = await setSettings(t, { no_show_burns: false });
    try {
      const { booking, m } = await booked(10 * MIN);
      t.clock.advance(2 * HOUR);
      try {
        await bookings.markNoShows();
      } finally {
        t.clock.advance(-2 * HOUR);
      }
      expect(
        (await t.prisma.membership.findUniqueOrThrow({ where: { id: m.id } })).visitsLeft,
      ).toBe(8);
      const admin = await makeUser(t.prisma, ['admin']);
      const res = await http()
        .post(`/bookings/${booking.id}/checkin`)
        .set('Authorization', `Bearer ${await tokenFor(t, admin)}`)
        .send({ reason: 'Отметка задним числом' });
      expect(res.body.membership).toMatchObject({ visitsLeft: 7, reserved: 0 });
      await expectBalancesMatchLedger(t.prisma);
    } finally {
      await restore();
    }
  });

  it('an admin undoes a check-in: visit back, booking booked again; trainers cannot', async () => {
    const { booking, m, token, session } = await booked();
    await scan(token, { token: await qr() });
    const trainer = await trainerUserOf(session.id);
    const denied = await http()
      .post(`/bookings/${booking.id}/checkin/undo`)
      .set('Authorization', `Bearer ${await tokenFor(t, trainer)}`)
      .send({ reason: 'Ошибка' });
    expect(denied.status).toBe(403);
    const admin = await makeUser(t.prisma, ['admin']);
    const res = await http()
      .post(`/bookings/${booking.id}/checkin/undo`)
      .set('Authorization', `Bearer ${await tokenFor(t, admin)}`)
      .send({ reason: 'Отметили не ту ученицу' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ bookingId: booking.id, status: 'booked' });
    expect(await t.prisma.checkin.count({ where: { bookingId: booking.id } })).toBe(0);
    const after = await t.prisma.membership.findUniqueOrThrow({ where: { id: m.id } });
    expect(after).toMatchObject({ visitsLeft: 8, reserved: 1 });
    await expectBalancesMatchLedger(t.prisma);
    // she can check in again
    expect((await scan(token, { token: await qr() })).status).toBe(200);
    const again = await http()
      .post(`/bookings/${booking.id}/checkin/undo`)
      .set('Authorization', `Bearer ${await tokenFor(t, admin)}`)
      .send({ reason: 'x' });
    expect(again.body.code).toBe('VALIDATION_FAILED');
  });

  it('roster: the trainer sees her group without phones, admins with phones', async () => {
    const session = await w.session(20 * MIN);
    const a = await client();
    const b = await client();
    const ba = await book(a.user.id, session.id);
    await book(b.user.id, session.id);
    await scan(a.token, { token: await qr() });
    const trainer = await trainerUserOf(session.id);

    const res = await http()
      .get(`/sessions/${session.id}/roster`)
      .set('Authorization', `Bearer ${await tokenFor(t, trainer)}`);
    expect(res.status).toBe(200);
    expect(res.body.entries).toHaveLength(2);
    expect(res.body.entries[0]).toMatchObject({
      bookingId: ba.id,
      status: 'attended',
      checkinMethod: 'qr',
      phone: null,
      visitsInStudio: 0,
      membershipName: '8 занятий',
    });
    expect(res.body.entries[1]).toMatchObject({ status: 'booked', checkedInAt: null });

    const admin = await makeUser(t.prisma, ['admin']);
    const asAdmin = await http()
      .get(`/sessions/${session.id}/roster`)
      .set('Authorization', `Bearer ${await tokenFor(t, admin)}`);
    expect(asAdmin.body.entries[0].phone).toBe(a.user.phone);

    const stranger = await makeUser(t.prisma, ['trainer']);
    const denied = await http()
      .get(`/sessions/${session.id}/roster`)
      .set('Authorization', `Bearer ${await tokenFor(t, stranger)}`);
    expect(denied.status).toBe(403);
  });
});

describe('kiosk tablets', () => {
  const redis = () => t.get<Redis>(REDIS as never);

  afterEach(async () => {
    const keys = await redis().keys('rl:kiosk-pair:*');
    if (keys.length) await redis().del(...keys);
  });

  it('admin adds a device, the tablet pairs once with the code and gets its info', async () => {
    const admin = await makeUser(t.prisma, ['admin']);
    const auth = `Bearer ${await tokenFor(t, admin)}`;
    const created = await http()
      .post('/kiosk-devices')
      .set('Authorization', auth)
      .send({ branchId: w.branch.id, name: 'Стойка 2' });
    expect(created.status).toBe(201);
    expect(created.body.pairingCode).toMatch(/^\d{6}$/);
    expect(created.body.device).toMatchObject({ name: 'Стойка 2', isActive: true, pairedAt: null });

    const paired = await http().post('/kiosk/pair').send({ code: created.body.pairingCode });
    expect(paired.status).toBe(200);
    expect(paired.body.kiosk).toMatchObject({
      deviceId: created.body.device.id,
      branchId: w.branch.id,
      checkinMode: 'kiosk_qr',
      qrRotateSec: 30,
    });
    const again = await http().post('/kiosk/pair').send({ code: created.body.pairingCode });
    expect(again.body.code).toBe('PAIRING_CODE_INVALID');

    const me = await http().get('/kiosk/me').set('X-Kiosk-Token', paired.body.deviceToken);
    expect(me.status).toBe(200);
    expect(me.body.deviceName).toBe('Стойка 2');

    const q = await http().get('/kiosk/qr').set('X-Kiosk-Token', paired.body.deviceToken);
    expect(q.body.token).toMatch(/^EK1\./);
    expect(Date.parse(q.body.expiresAt) - Date.parse(q.body.issuedAt)).toBe(60_000);
    expect(Date.parse(q.body.refreshAt) - Date.parse(q.body.issuedAt)).toBe(30_000);

    const list = await http()
      .get(`/kiosk-devices?branchId=${w.branch.id}`)
      .set('Authorization', auth);
    expect(list.body.map((d: { id: string }) => d.id)).toContain(created.body.device.id);
  });

  it('a pairing code expires after 10 minutes; a new code replaces the old tablet', async () => {
    const admin = await makeUser(t.prisma, ['admin']);
    const auth = `Bearer ${await tokenFor(t, admin)}`;
    const created = await http()
      .post('/kiosk-devices')
      .set('Authorization', auth)
      .send({ branchId: w.branch.id, name: 'Стойка 3' });
    t.clock.advance(11 * MIN);
    const late = await http().post('/kiosk/pair').send({ code: created.body.pairingCode });
    t.clock.advance(-11 * MIN);
    expect(late.body.code).toBe('PAIRING_CODE_INVALID');

    const fresh = await http()
      .post(`/kiosk-devices/${created.body.device.id}/pairing-code`)
      .set('Authorization', auth);
    const first = await http().post('/kiosk/pair').send({ code: fresh.body.pairingCode });
    const again = await http()
      .post(`/kiosk-devices/${created.body.device.id}/pairing-code`)
      .set('Authorization', auth);
    const second = await http().post('/kiosk/pair').send({ code: again.body.pairingCode });
    expect(
      (await http().get('/kiosk/me').set('X-Kiosk-Token', first.body.deviceToken)).status,
    ).toBe(401);
    expect(
      (await http().get('/kiosk/me').set('X-Kiosk-Token', second.body.deviceToken)).status,
    ).toBe(200);
  });

  it('a revoked tablet is refused with KIOSK_REVOKED; clients and wrong tokens get nothing', async () => {
    const admin = await makeUser(t.prisma, ['admin']);
    const auth = `Bearer ${await tokenFor(t, admin)}`;
    const k = await makeKiosk(t, w.branch.id);
    const revoked = await http()
      .post(`/kiosk-devices/${k.device.id}/revoke`)
      .set('Authorization', auth)
      .send({ reason: 'Планшет украли' });
    expect(revoked.body.isActive).toBe(false);
    const me = await http().get('/kiosk/me').set('X-Kiosk-Token', k.token);
    expect(me.status).toBe(403);
    expect(me.body.code).toBe('KIOSK_REVOKED');
    const code = await http()
      .post(`/kiosk-devices/${k.device.id}/pairing-code`)
      .set('Authorization', auth);
    expect(code.body.code).toBe('KIOSK_REVOKED');

    expect((await http().get('/kiosk/me').set('X-Kiosk-Token', 'nope')).status).toBe(401);
    expect((await http().get('/kiosk/me')).status).toBe(401);
    const { token } = await client();
    const asClient = await http()
      .post('/kiosk-devices')
      .set('Authorization', `Bearer ${token}`)
      .send({ branchId: w.branch.id, name: 'x' });
    expect(asClient.status).toBe(403);
  });

  it('wrong pairing codes are rate limited per address', async () => {
    let last;
    for (let i = 0; i < 11; i++) last = await http().post('/kiosk/pair').send({ code: '999999' });
    expect(last!.status).toBe(429);
    expect(last!.body.code).toBe('RATE_LIMITED');
  });

  it("the feed shows today's check-ins of the branch with short names", async () => {
    const own = await makeWorld(t);
    const ownKiosk = await makeKiosk(t, own.branch.id);
    const user = await makeUser(t.prisma, ['client'], { firstName: 'Анна', lastName: 'Ким' });
    await giveMembership(t, user.id, own.types.p8.id);
    const c = { user, token: await tokenFor(t, user) };
    const session = await own.session(10 * MIN);
    await book(c.user.id, session.id);
    expect((await scan(c.token, { token: await qr(ownKiosk.device) })).status).toBe(200);
    const feed = await http().get('/kiosk/checkins').set('X-Kiosk-Token', ownKiosk.token);
    expect(feed.body).toHaveLength(1);
    expect(feed.status).toBe(200);
    expect(feed.body[0]).toMatchObject({ displayName: 'Анна К.', method: 'qr' });
    expect(JSON.stringify(feed.body)).not.toContain(c.user.phone!);
  });
});

describe('personal QR of the client (checkin_mode = client_qr)', () => {
  it('is off by default', async () => {
    const { token } = await client();
    const res = await http().get('/me/checkin-qr').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
    const scanByKiosk = await http()
      .post('/kiosk/scan')
      .set('X-Kiosk-Token', kiosk.token)
      .send({ token: 'EC1.whatever.whatever' });
    expect(scanByKiosk.status).toBe(403);
  });

  it('the kiosk scans the client QR: same checks, method qr_staff_scan', async () => {
    const restore = await setSettings(t, { checkin_mode: 'client_qr' });
    try {
      const { token, booking, m } = await booked();
      const mine = await http().get('/me/checkin-qr').set('Authorization', `Bearer ${token}`);
      expect(mine.body.token).toMatch(/^EC1\./);
      const res = await http()
        .post('/kiosk/scan')
        .set('X-Kiosk-Token', kiosk.token)
        .send({ token: mine.body.token });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        bookingId: booking.id,
        method: 'qr_staff_scan',
        membership: { id: m.id, visitsLeft: 7 },
      });
      const again = await http()
        .post('/kiosk/scan')
        .set('X-Kiosk-Token', kiosk.token)
        .send({ token: mine.body.token });
      expect(again.body.code).toBe('ALREADY_CHECKED_IN');

      t.clock.advance(61_000);
      const old = await http()
        .post('/kiosk/scan')
        .set('X-Kiosk-Token', kiosk.token)
        .send({ token: mine.body.token });
      t.clock.advance(-61_000);
      expect(old.body.code).toBe('QR_EXPIRED');
    } finally {
      await restore();
    }
  });
});
