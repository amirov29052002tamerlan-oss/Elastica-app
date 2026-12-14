import request from 'supertest';
import { BookingsService } from '../src/modules/bookings/bookings.service.js';
import { LedgerService } from '../src/modules/memberships/ledger.service.js';
import { MembershipsService } from '../src/modules/memberships/memberships.service.js';
import {
  DAY,
  HOUR,
  type TestApp,
  type World,
  bootApp,
  expectBalancesMatchLedger,
  giveMembership,
  ledgerSum,
  makeUser,
  makeWorld,
  tokenFor,
} from './fixtures.js';

let t: TestApp;
let w: World;
let memberships: MembershipsService;
let bookings: BookingsService;

beforeAll(async () => {
  t = await bootApp();
  w = await makeWorld(t);
  memberships = t.get(MembershipsService);
  bookings = t.get(BookingsService);
});

afterAll(async () => {
  await t?.close();
});

const book = (userId: string, sessionId: string) =>
  bookings.book({ userId, sessionId, source: 'app', actorId: userId });

describe('ledger invariant (stage 1 criterion)', () => {
  it('balance always equals the ledger sum, through every kind of operation', async () => {
    const admin = await makeUser(t.prisma, ['admin']);
    const users = await Promise.all(Array.from({ length: 4 }, () => makeUser(t.prisma)));
    const ms = [];
    for (const [i, u] of users.entries()) {
      ms.push(await giveMembership(t, u.id, i % 2 ? w.types.unlim.id : w.types.p8.id));
    }
    const sessions = await Promise.all([1, 2, 3, 4, 5].map((d) => w.session(d * DAY)));
    const soon = await w.session(3 * HOUR);
    const done: string[] = [];
    for (const u of users) {
      for (const s of sessions.slice(0, 3)) done.push((await book(u.id, s.id)).id);
      done.push((await book(u.id, soon.id)).id);
    }
    // free cancel, late cancel, staff late cancel
    await bookings.cancel(done[0]!, { id: users[0]!.id, staff: false });
    await bookings.cancel(done[3]!, { id: users[0]!.id, staff: false }, { confirmLate: true });
    await bookings.cancel(done[7]!, { id: admin.id, staff: true }, { asLate: true });
    // manual adjustments
    await memberships.manualAdjust(admin.id, ms[0]!.id, 2, 'подарок за отзыв');
    await memberships.manualAdjust(admin.id, ms[2]!.id, -1, 'ошибка продажи');
    // no-shows for the soon session
    t.clock.advance(5 * HOUR);
    try {
      await bookings.markNoShows();
    } finally {
      t.clock.advance(-5 * HOUR);
    }
    await expectBalancesMatchLedger(t.prisma);
    const m0 = await t.prisma.membership.findUniqueOrThrow({ where: { id: ms[0]!.id } });
    // 8 + 2 (adjust) - 1 (late cancel); 2 bookings still reserved
    expect(m0).toMatchObject({ visitsLeft: 9, reserved: 2 });
    expect(await ledgerSum(t.prisma, m0.id)).toEqual({ visits: 9, reserved: 2 });
  });

  it('the ledger service recomputes the cache from the whole ledger', async () => {
    const u = await makeUser(t.prisma);
    const m = await giveMembership(t, u.id, w.types.p8.id);
    // corrupt the cache on purpose: the next ledger write fixes it
    await t.prisma.membership.update({ where: { id: m.id }, data: { visitsLeft: 3, reserved: 5 } });
    await t.prisma.$transaction((tx) =>
      t.get(LedgerService).apply(tx, m.id, 'manual_adjust', { deltaVisits: 1, comment: 'fix' }),
    );
    expect(await t.prisma.membership.findUniqueOrThrow({ where: { id: m.id } })).toMatchObject({
      visitsLeft: 9,
      reserved: 0,
    });
  });
});

describe('issue and activation', () => {
  it('on_purchase: active at once, valid until studio midnight after validity days', async () => {
    const u = await makeUser(t.prisma);
    const m = await giveMembership(t, u.id, w.types.p8.id);
    expect(m.status).toBe('active');
    // bought Mon 14.12 08:00 Almaty, 30 days -> expires 13.01 00:00 Almaty = 12.01 19:00 UTC
    expect(m.expiresAt!.toISOString()).toBe('2027-01-12T19:00:00.000Z');
    const h = await t.prisma.membershipLedger.findMany({ where: { membershipId: m.id } });
    expect(h.map((r) => [r.op, r.deltaVisits])).toEqual([['purchase', 8]]);
  });

  it('on_first_visit: pending, bookable, auto-activated after auto_activate_days', async () => {
    const u = await makeUser(t.prisma);
    const m = await giveMembership(t, u.id, w.types.firstVisit.id);
    expect(m).toMatchObject({ status: 'pending_activation', startsAt: null, expiresAt: null });
    const b = await book(u.id, (await w.session(DAY)).id);
    expect(b.membershipId).toBe(m.id);
    const status = async () =>
      (await t.prisma.membership.findUniqueOrThrow({ where: { id: m.id } })).status;
    await memberships.autoActivateDue(new Date(t.clock.now().getTime() + 29 * DAY));
    expect(await status()).toBe('pending_activation');
    await memberships.autoActivateDue(new Date(t.clock.now().getTime() + 31 * DAY));
    const after = await t.prisma.membership.findUniqueOrThrow({ where: { id: m.id } });
    expect(after.status).toBe('active');
    expect(after.startsAt!.getTime()).toBe(m.activateBy!.getTime());
  });

  it('staff can issue a membership (audited)', async () => {
    const admin = await makeUser(t.prisma, ['admin']);
    const u = await makeUser(t.prisma);
    const r = await request(t.app.getHttpServer())
      .post('/memberships')
      .set('Authorization', `Bearer ${await tokenFor(t, admin)}`)
      .send({ userId: u.id, typeId: w.types.p8.id, comment: 'оплата наличными' })
      .expect(201);
    expect(r.body).toMatchObject({ status: 'active', visitsLeft: 8, available: 8 });
    expect(await t.prisma.auditLog.count({ where: { entityId: r.body.id, action: 'issue' } })).toBe(
      1,
    );
  });
});

describe('freeze', () => {
  it('moves the expiry, blocks booking, and early unfreeze returns unused days', async () => {
    const u = await makeUser(t.prisma);
    const m = await giveMembership(t, u.id, w.types.p8.id);
    const frozen = await memberships.freeze(u.id, m.id, 7);
    expect(frozen).toMatchObject({ status: 'frozen', freezeDaysUsed: 7 });
    expect(new Date(frozen.expiresAt!).getTime()).toBe(m.expiresAt!.getTime() + 7 * DAY);
    await expect(book(u.id, (await w.session(DAY)).id)).rejects.toMatchObject({
      code: 'NO_MEMBERSHIP',
    });

    t.clock.advance(2 * DAY);
    try {
      const back = await memberships.unfreeze(u.id, m.id);
      expect(back).toMatchObject({ status: 'active', freezeDaysUsed: 2, frozenUntil: null });
      expect(new Date(back.expiresAt!).getTime()).toBe(m.expiresAt!.getTime() + 2 * DAY);
    } finally {
      t.clock.advance(-2 * DAY);
    }
    const ops = await t.prisma.membershipLedger.findMany({
      where: { membershipId: m.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(ops.map((o) => [o.op, o.deltaDays])).toEqual([
      ['purchase', 0],
      ['freeze', 7],
      ['unfreeze', -5],
    ]);
  });

  it('is refused over the limit, for types without freeze, and with bookings in the period', async () => {
    const u = await makeUser(t.prisma);
    const m = await giveMembership(t, u.id, w.types.p8.id);
    await expect(memberships.freeze(u.id, m.id, 15)).rejects.toMatchObject({
      code: 'FREEZE_LIMIT_EXCEEDED',
    });
    const single = await giveMembership(t, u.id, w.types.p1.id);
    await expect(memberships.freeze(u.id, single.id, 1)).rejects.toMatchObject({
      code: 'FREEZE_NOT_ALLOWED',
    });
    const b = await book(u.id, (await w.session(2 * DAY)).id);
    const err = await memberships.freeze(u.id, b.membershipId!, 5).catch((e) => e);
    expect(err).toMatchObject({ code: 'FREEZE_HAS_BOOKINGS', details: { bookingIds: [b.id] } });
    const other = await makeUser(t.prisma);
    await expect(memberships.freeze(other.id, m.id, 1)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(memberships.unfreeze(u.id, m.id)).rejects.toMatchObject({
      code: 'FREEZE_NOT_ALLOWED',
    });
  });

  it('ends by itself when the period is over', async () => {
    const u = await makeUser(t.prisma);
    const m = await giveMembership(t, u.id, w.types.p8.id);
    await memberships.freeze(u.id, m.id, 3);
    expect(
      await memberships.unfreezeDue(new Date(t.clock.now().getTime() + 4 * DAY)),
    ).toBeGreaterThanOrEqual(1);
    expect((await t.prisma.membership.findUniqueOrThrow({ where: { id: m.id } })).status).toBe(
      'active',
    );
  });
});

describe('expiry', () => {
  it('burns unused visits at expiry but keeps reserved ones', async () => {
    const u = await makeUser(t.prisma);
    const m = await giveMembership(t, u.id, w.types.p8.id);
    await book(u.id, (await w.session(DAY)).id);
    expect(
      await memberships.expireDue(new Date(m.expiresAt!.getTime() + 1000)),
    ).toBeGreaterThanOrEqual(1);
    const after = await t.prisma.membership.findUniqueOrThrow({ where: { id: m.id } });
    expect(after).toMatchObject({ status: 'expired', visitsLeft: 1, reserved: 1 });
    const expire = await t.prisma.membershipLedger.findFirstOrThrow({
      where: { membershipId: m.id, op: 'expire' },
    });
    expect(expire.deltaVisits).toBe(-7);
    await expectBalancesMatchLedger(t.prisma);
  });

  it('notifies once when expiry is near', async () => {
    const u = await makeUser(t.prisma);
    const m = await giveMembership(t, u.id, w.types.p8.id);
    const near = new Date(m.expiresAt!.getTime() - 2 * DAY);
    expect(await memberships.notifyExpiring(near)).toBeGreaterThanOrEqual(1);
    await memberships.notifyExpiring(near);
    expect(
      await t.prisma.notification.count({ where: { userId: u.id, type: 'membership_expiring' } }),
    ).toBe(1);
  });
});

describe('HTTP', () => {
  it('catalog, my memberships and history', async () => {
    const u = await makeUser(t.prisma);
    const auth = `Bearer ${await tokenFor(t, u)}`;
    const m = await giveMembership(t, u.id, w.types.p8.id);
    await book(u.id, (await w.session(DAY)).id);
    const catalog = await request(t.app.getHttpServer()).get('/membership-types').expect(200);
    const p8 = catalog.body.find((c: { id: string }) => c.id === w.types.p8.id);
    expect(p8).toMatchObject({
      priceKzt: 30000,
      pricePerVisitKzt: 3750,
      classTypeIds: [w.stretch.id],
    });
    const mine = await request(t.app.getHttpServer())
      .get('/me/memberships')
      .set('Authorization', auth)
      .expect(200);
    expect(mine.body[0]).toMatchObject({
      id: m.id,
      visitsLeft: 8,
      reserved: 1,
      available: 7,
      freezeDaysAllowed: 14,
    });
    const hist = await request(t.app.getHttpServer())
      .get(`/memberships/${m.id}/history`)
      .set('Authorization', auth)
      .expect(200);
    expect(hist.body.map((h: { op: string }) => h.op)).toEqual(['reserve', 'purchase']);
    expect(hist.body[0].session.classTypeNameRu).toBe('Стретчинг');
    const other = await makeUser(t.prisma);
    await request(t.app.getHttpServer())
      .get(`/memberships/${m.id}/history`)
      .set('Authorization', `Bearer ${await tokenFor(t, other)}`)
      .expect(404);
    const fr = await request(t.app.getHttpServer())
      .post(`/me/memberships/${m.id}/freeze`)
      .set('Authorization', auth)
      .send({ days: 3 })
      .expect(409);
    expect(fr.body.code).toBe('FREEZE_HAS_BOOKINGS');
  });

  it('manual adjust needs a comment and the admin role, and cannot go below reserved', async () => {
    const admin = await makeUser(t.prisma, ['admin']);
    const u = await makeUser(t.prisma);
    const m = await giveMembership(t, u.id, w.types.p1.id);
    await book(u.id, (await w.session(DAY)).id);
    const auth = `Bearer ${await tokenFor(t, admin)}`;
    await request(t.app.getHttpServer())
      .post(`/memberships/${m.id}/adjust`)
      .set('Authorization', auth)
      .send({ deltaVisits: 1 })
      .expect(400);
    await request(t.app.getHttpServer())
      .post(`/memberships/${m.id}/adjust`)
      .set('Authorization', `Bearer ${await tokenFor(t, u)}`)
      .send({ deltaVisits: 5, comment: 'хочу' })
      .expect(403);
    const below = await request(t.app.getHttpServer())
      .post(`/memberships/${m.id}/adjust`)
      .set('Authorization', auth)
      .send({ deltaVisits: -1, comment: 'проверка' })
      .expect(400);
    expect(below.body.code).toBe('VALIDATION_FAILED');
    const ok = await request(t.app.getHttpServer())
      .post(`/memberships/${m.id}/adjust`)
      .set('Authorization', auth)
      .send({ deltaVisits: 2, comment: 'компенсация' })
      .expect(200);
    expect(ok.body.visitsLeft).toBe(3);
    const audit = await t.prisma.auditLog.findFirstOrThrow({
      where: { entityId: m.id, action: 'manual_adjust' },
    });
    expect(audit).toMatchObject({ actorId: admin.id, reason: 'компенсация' });
    const unlim = await giveMembership(t, u.id, w.types.unlim.id);
    const r = await request(t.app.getHttpServer())
      .post(`/memberships/${unlim.id}/adjust`)
      .set('Authorization', auth)
      .send({ deltaVisits: 1, comment: 'безлимит' })
      .expect(422);
    expect(r.body.code).toBe('MEMBERSHIP_INVALID');
  });
});
