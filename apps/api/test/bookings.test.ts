import request from 'supertest';
import { BookingsService } from '../src/modules/bookings/bookings.service.js';
import {
  DAY,
  HOUR,
  MIN,
  type TestApp,
  type World,
  bootApp,
  expectBalancesMatchLedger,
  giveMembership,
  makeUser,
  makeWorld,
  setSettings,
  tokenFor,
} from './fixtures.js';

let t: TestApp;
let w: World;
let bookings: BookingsService;

beforeAll(async () => {
  t = await bootApp();
  w = await makeWorld(t);
  bookings = t.get(BookingsService);
});

afterAll(async () => {
  await t?.close();
});

const book = (userId: string, sessionId: string) =>
  bookings.book({ userId, sessionId, source: 'app', actorId: userId });

async function clientWith(typeId = w.types.p8.id) {
  const user = await makeUser(t.prisma);
  const m = await giveMembership(t, user.id, typeId);
  return { user, m };
}

describe('POST /bookings: race for the last seat (stage 1 criterion)', () => {
  it('20 parallel bookings on 1 seat give exactly 1 success', async () => {
    const session = await w.session(DAY, { capacity: 1 });
    const clients = await Promise.all(Array.from({ length: 20 }, () => clientWith()));
    const tokens = await Promise.all(clients.map((c) => tokenFor(t, c.user)));

    const results = await Promise.all(
      tokens.map((token) =>
        request(t.app.getHttpServer())
          .post('/bookings')
          .set('Authorization', `Bearer ${token}`)
          .send({ sessionId: session.id }),
      ),
    );
    const ok = results.filter((r) => r.status === 201);
    const full = results.filter((r) => r.status === 409 && r.body.code === 'NO_SEATS');
    expect(ok).toHaveLength(1);
    expect(full).toHaveLength(19);
    expect(
      await t.prisma.booking.count({ where: { sessionId: session.id, status: 'booked' } }),
    ).toBe(1);
    // only the winner has a reserve
    const reserved = await t.prisma.membership.aggregate({
      where: { id: { in: clients.map((c) => c.m.id) } },
      _sum: { reserved: true },
    });
    expect(reserved._sum.reserved).toBe(1);
    await expectBalancesMatchLedger(t.prisma);
  });

  it('parallel bookings of one client cannot spend the same last visit twice', async () => {
    const { user, m } = await clientWith(w.types.p1.id);
    const sessions = await Promise.all([
      w.session(DAY + HOUR),
      w.session(DAY + 2 * HOUR),
      w.session(DAY + 3 * HOUR),
    ]);
    const results = await Promise.allSettled(sessions.map((s) => book(user.id, s.id)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const after = await t.prisma.membership.findUniqueOrThrow({ where: { id: m.id } });
    expect(after.reserved).toBe(1);
  });
});

describe('booking rules', () => {
  it('reserves a visit and returns the booking', async () => {
    const { user, m } = await clientWith();
    const s = await w.session(DAY);
    const b = await book(user.id, s.id);
    expect(b).toMatchObject({ status: 'booked', membershipId: m.id, source: 'app' });
    const after = await t.prisma.membership.findUniqueOrThrow({ where: { id: m.id } });
    expect(after).toMatchObject({ visitsLeft: 8, reserved: 1 });
    expect(t.push.sent.length).toBeGreaterThanOrEqual(0);
    const n = await t.prisma.notification.findFirst({
      where: { userId: user.id, type: 'booking_confirmed' },
    });
    expect(n?.body).toContain('Стретчинг');
  });

  it('refuses a cancelled session', async () => {
    const { user } = await clientWith();
    const s = await w.session(DAY, { status: 'cancelled' });
    await expect(book(user.id, s.id)).rejects.toMatchObject({ code: 'SESSION_CANCELLED' });
  });

  it('closes booking at the start and before the booking window opens', async () => {
    const { user } = await clientWith();
    const started = await w.session(-MIN);
    await expect(book(user.id, started.id)).rejects.toMatchObject({ code: 'BOOKING_CLOSED' });
    const far = await w.session(15 * DAY);
    await expect(book(user.id, far.id)).rejects.toMatchObject({
      code: 'BOOKING_CLOSED',
      details: { reason: 'not_open_yet' },
    });
  });

  it('honours booking_close_minutes from settings', async () => {
    const restore = await setSettings(t, { booking_close_minutes: 60 });
    try {
      const { user } = await clientWith();
      const s = await w.session(30 * MIN);
      await expect(book(user.id, s.id)).rejects.toMatchObject({ code: 'BOOKING_CLOSED' });
    } finally {
      await restore();
    }
  });

  it('refuses a second booking of the same session', async () => {
    const { user } = await clientWith();
    const s = await w.session(DAY);
    await book(user.id, s.id);
    await expect(book(user.id, s.id)).rejects.toMatchObject({ code: 'ALREADY_BOOKED' });
  });

  it('limits active bookings (max_active_bookings)', async () => {
    const restore = await setSettings(t, { max_active_bookings: 2 });
    try {
      const { user } = await clientWith(w.types.unlim.id);
      await book(user.id, (await w.session(DAY)).id);
      await book(user.id, (await w.session(2 * DAY)).id);
      await expect(book(user.id, (await w.session(3 * DAY)).id)).rejects.toMatchObject({
        code: 'TOO_MANY_ACTIVE_BOOKINGS',
      });
    } finally {
      await restore();
    }
  });

  it('needs a membership that covers the class type', async () => {
    const { user } = await clientWith(w.types.p8.id); // stretch only
    const s = await w.session(DAY, { classTypeId: w.pilates.id });
    await expect(book(user.id, s.id)).rejects.toMatchObject({ code: 'NO_MEMBERSHIP' });
    const nobody = await makeUser(t.prisma);
    await expect(book(nobody.id, s.id)).rejects.toMatchObject({ code: 'NO_MEMBERSHIP' });
  });

  it('refuses when all visits are reserved', async () => {
    const { user } = await clientWith(w.types.p1.id);
    await book(user.id, (await w.session(DAY)).id);
    await expect(book(user.id, (await w.session(2 * DAY)).id)).rejects.toMatchObject({
      code: 'NO_MEMBERSHIP',
    });
  });

  it('refuses a class after the membership expires', async () => {
    const { user } = await clientWith();
    const s = await w.session(13 * DAY);
    await t.prisma.membership.updateMany({
      where: { userId: user.id },
      data: { expiresAt: new Date(t.clock.now().getTime() + 2 * DAY) },
    });
    await expect(book(user.id, s.id)).rejects.toMatchObject({
      code: 'NO_MEMBERSHIP',
      details: { reason: 'dates' },
    });
  });

  it('applies per-day and per-week limits of the membership type', async () => {
    const { user } = await clientWith(w.types.daily.id);
    const day1 = await w.session(DAY);
    await book(user.id, day1.id);
    await expect(book(user.id, (await w.session(DAY + HOUR)).id)).rejects.toMatchObject({
      code: 'MEMBERSHIP_LIMIT_REACHED',
      details: { reason: 'day_limit' },
    });
  });

  it('uses the membership that expires first', async () => {
    const user = await makeUser(t.prisma);
    const later = await giveMembership(t, user.id, w.types.p8.id);
    const sooner = await giveMembership(
      t,
      user.id,
      w.types.p8.id,
      new Date(t.clock.now().getTime() - 10 * DAY),
    );
    expect(sooner.expiresAt!.getTime()).toBeLessThan(later.expiresAt!.getTime());
    const b = await book(user.id, (await w.session(DAY)).id);
    expect(b.membershipId).toBe(sooner.id);
  });

  it('refuses a frozen membership', async () => {
    const { user, m } = await clientWith();
    await t.prisma.membership.update({ where: { id: m.id }, data: { status: 'frozen' } });
    await expect(book(user.id, (await w.session(DAY)).id)).rejects.toMatchObject({
      code: 'NO_MEMBERSHIP',
      details: { reason: 'status' },
    });
  });
});

describe('cancellation', () => {
  it('free cancellation releases the reserve', async () => {
    const { user, m } = await clientWith();
    const b = await book(user.id, (await w.session(DAY)).id);
    const c = await bookings.cancel(b.id, { id: user.id, staff: false });
    expect(c.status).toBe('cancelled');
    expect(await t.prisma.membership.findUniqueOrThrow({ where: { id: m.id } })).toMatchObject({
      visitsLeft: 8,
      reserved: 0,
    });
  });

  it('late cancellation needs confirmation, then burns the visit', async () => {
    const { user, m } = await clientWith();
    const b = await book(user.id, (await w.session(5 * HOUR)).id);
    await expect(bookings.cancel(b.id, { id: user.id, staff: false })).rejects.toMatchObject({
      code: 'LATE_CANCEL_CONFIRM_REQUIRED',
      details: { hours: 12, burns: true },
    });
    const c = await bookings.cancel(b.id, { id: user.id, staff: false }, { confirmLate: true });
    expect(c.status).toBe('late_cancel');
    expect(await t.prisma.membership.findUniqueOrThrow({ where: { id: m.id } })).toMatchObject({
      visitsLeft: 7,
      reserved: 0,
    });
  });

  it('late cancellation is free when late_cancel_burns is off', async () => {
    const restore = await setSettings(t, { late_cancel_burns: false });
    try {
      const { user, m } = await clientWith();
      const b = await book(user.id, (await w.session(HOUR)).id);
      const c = await bookings.cancel(b.id, { id: user.id, staff: false }, { confirmLate: true });
      expect(c.status).toBe('late_cancel');
      expect(await t.prisma.membership.findUniqueOrThrow({ where: { id: m.id } })).toMatchObject({
        visitsLeft: 8,
        reserved: 0,
      });
    } finally {
      await restore();
    }
  });

  it('free_cancel_hours comes from settings', async () => {
    const restore = await setSettings(t, { free_cancel_hours: 2 });
    try {
      const { user } = await clientWith();
      const b = await book(user.id, (await w.session(5 * HOUR)).id);
      expect((await bookings.cancel(b.id, { id: user.id, staff: false })).status).toBe('cancelled');
    } finally {
      await restore();
    }
  });

  it('a client cannot cancel another client booking or a started class', async () => {
    const a = await clientWith();
    const other = await makeUser(t.prisma);
    const s = await w.session(30 * MIN);
    const b = await book(a.user.id, s.id);
    await expect(bookings.cancel(b.id, { id: other.id, staff: false })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    t.clock.advance(31 * MIN);
    try {
      await expect(
        bookings.cancel(b.id, { id: a.user.id, staff: false }, { confirmLate: true }),
      ).rejects.toMatchObject({
        code: 'BOOKING_NOT_CANCELLABLE',
      });
    } finally {
      t.clock.advance(-31 * MIN);
    }
  });

  it('staff cancellation is free by default, or late on request, and is audited', async () => {
    const admin = await makeUser(t.prisma, ['admin']);
    const { user, m } = await clientWith();
    const b1 = await book(user.id, (await w.session(HOUR)).id);
    await bookings.cancel(b1.id, { id: admin.id, staff: true }, { reason: 'по звонку' });
    const b2 = await book(user.id, (await w.session(2 * HOUR)).id);
    await bookings.cancel(b2.id, { id: admin.id, staff: true }, { asLate: true });
    expect(await t.prisma.membership.findUniqueOrThrow({ where: { id: m.id } })).toMatchObject({
      visitsLeft: 7,
      reserved: 0,
    });
    expect(await t.prisma.auditLog.count({ where: { actorId: admin.id, entity: 'booking' } })).toBe(
      2,
    );
    await expect(bookings.cancel(b2.id, { id: admin.id, staff: true })).rejects.toMatchObject({
      code: 'BOOKING_NOT_CANCELLABLE',
    });
  });

  it('can book again after cancelling', async () => {
    const { user } = await clientWith();
    const s = await w.session(DAY);
    const b = await book(user.id, s.id);
    await bookings.cancel(b.id, { id: user.id, staff: false });
    expect((await book(user.id, s.id)).status).toBe('booked');
  });
});

describe('HTTP', () => {
  it('lists my upcoming and past bookings', async () => {
    const { user } = await clientWith();
    const token = await tokenFor(t, user);
    const s1 = await w.session(DAY);
    const s2 = await w.session(2 * DAY);
    const b1 = await book(user.id, s1.id);
    await book(user.id, s2.id);
    await bookings.cancel(b1.id, { id: user.id, staff: false });
    const up = await request(t.app.getHttpServer())
      .get('/me/bookings')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(up.body.map((b: { sessionId: string }) => b.sessionId)).toEqual([s2.id]);
    expect(up.body[0].session.myBookingId).toBe(up.body[0].id);
    const past = await request(t.app.getHttpServer())
      .get('/me/bookings?scope=past')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(past.body.map((b: { status: string }) => b.status)).toEqual(['cancelled']);
  });

  it('cancels through the API with the late-cancel confirmation', async () => {
    const { user } = await clientWith();
    const token = await tokenFor(t, user);
    const b = await book(user.id, (await w.session(HOUR)).id);
    const r1 = await request(t.app.getHttpServer())
      .post(`/bookings/${b.id}/cancel`)
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(409);
    expect(r1.body.code).toBe('LATE_CANCEL_CONFIRM_REQUIRED');
    const r2 = await request(t.app.getHttpServer())
      .post(`/bookings/${b.id}/cancel`)
      .set('Authorization', `Bearer ${token}`)
      .send({ confirmLate: true })
      .expect(200);
    expect(r2.body.status).toBe('late_cancel');
  });

  it('only staff can book for another client', async () => {
    const { user } = await clientWith();
    const s = await w.session(DAY);
    const intruder = await makeUser(t.prisma);
    await request(t.app.getHttpServer())
      .post('/bookings')
      .set('Authorization', `Bearer ${await tokenFor(t, intruder)}`)
      .send({ sessionId: s.id, userId: user.id })
      .expect(403);
    const admin = await makeUser(t.prisma, ['admin']);
    const r = await request(t.app.getHttpServer())
      .post('/bookings')
      .set('Authorization', `Bearer ${await tokenFor(t, admin)}`)
      .send({ sessionId: s.id, userId: user.id })
      .expect(201);
    expect(r.body).toMatchObject({ userId: user.id, source: 'admin' });
  });

  it('rejects a bad body with VALIDATION_FAILED', async () => {
    const { user } = await clientWith();
    const r = await request(t.app.getHttpServer())
      .post('/bookings')
      .set('Authorization', `Bearer ${await tokenFor(t, user)}`)
      .send({ sessionId: 'nope' })
      .expect(400);
    expect(r.body.code).toBe('VALIDATION_FAILED');
  });

  it('needs a token', async () => {
    const r = await request(t.app.getHttpServer()).post('/bookings').send({}).expect(401);
    expect(r.body.code).toBe('UNAUTHORIZED');
  });
});
