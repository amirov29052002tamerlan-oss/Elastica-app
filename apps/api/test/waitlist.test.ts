import request from 'supertest';
import { BookingsService } from '../src/modules/bookings/bookings.service.js';
import { WaitlistService } from '../src/modules/waitlist/waitlist.service.js';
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
let waitlist: WaitlistService;

beforeAll(async () => {
  t = await bootApp();
  w = await makeWorld(t);
  bookings = t.get(BookingsService);
  waitlist = t.get(WaitlistService);
});

afterAll(async () => {
  await t?.close();
});

async function client(typeId: string | null = w.types.p8.id) {
  const user = await makeUser(t.prisma);
  const m = typeId ? await giveMembership(t, user.id, typeId) : null;
  return { user, m };
}

const book = (userId: string, sessionId: string) =>
  bookings.book({ userId, sessionId, source: 'app', actorId: userId });

/** A full one-seat session: returns the holder's booking and the session. */
async function fullSession(inMs = DAY) {
  const s = await w.session(inMs, { capacity: 1 });
  const holder = await client();
  const b = await book(holder.user.id, s.id);
  return { s, holder, b };
}

const entryOf = (id: string) => t.prisma.waitlistEntry.findUniqueOrThrow({ where: { id } });
const lastNotice = (userId: string) =>
  t.prisma.notification.findFirst({ where: { userId }, orderBy: { createdAt: 'desc' } });

describe('joining', () => {
  it('queues by join time and reports the position', async () => {
    const { s } = await fullSession();
    const a = await client();
    const b = await client();
    const ea = await waitlist.join(a.user.id, s.id);
    t.clock.advance(1000);
    const eb = await waitlist.join(b.user.id, s.id);
    t.clock.advance(-1000);
    expect(ea).toMatchObject({ status: 'waiting', position: 1 });
    expect(eb).toMatchObject({ status: 'waiting', position: 2 });
    expect((await waitlist.mine(b.user.id)).map((e) => e.id)).toEqual([eb.id]);
  });

  it('refuses when seats are free, when already booked or already waiting', async () => {
    const s = await w.session(DAY, { capacity: 2 });
    const a = await client();
    await expect(waitlist.join(a.user.id, s.id)).rejects.toMatchObject({ code: 'SEATS_AVAILABLE' });
    await book(a.user.id, s.id);
    await book((await client()).user.id, s.id);
    await expect(waitlist.join(a.user.id, s.id)).rejects.toMatchObject({ code: 'ALREADY_BOOKED' });
    const b = await client();
    await waitlist.join(b.user.id, s.id);
    await expect(waitlist.join(b.user.id, s.id)).rejects.toMatchObject({
      code: 'ALREADY_IN_WAITLIST',
    });
  });

  it('refuses when the waitlist is disabled, or the session is cancelled or closed', async () => {
    const { s } = await fullSession();
    const a = await client();
    const restore = await setSettings(t, { waitlist_enabled: false });
    try {
      await expect(waitlist.join(a.user.id, s.id)).rejects.toMatchObject({
        code: 'WAITLIST_DISABLED',
      });
    } finally {
      await restore();
    }
    const cancelled = await w.session(DAY, { status: 'cancelled' });
    await expect(waitlist.join(a.user.id, cancelled.id)).rejects.toMatchObject({
      code: 'SESSION_CANCELLED',
    });
    const started = await w.session(-MIN, { capacity: 1 });
    await expect(waitlist.join(a.user.id, started.id)).rejects.toMatchObject({
      code: 'BOOKING_CLOSED',
    });
  });
});

describe('a freed seat', () => {
  it('is offered to the first in line, who confirms it', async () => {
    const { s, holder, b } = await fullSession();
    const a = await client();
    const second = await client();
    const ea = await waitlist.join(a.user.id, s.id);
    t.clock.advance(1000);
    await waitlist.join(second.user.id, s.id);
    t.clock.advance(-1000);

    await bookings.cancel(b.id, { id: holder.user.id, staff: false });
    const offered = await entryOf(ea.id);
    expect(offered.status).toBe('offered');
    expect(offered.offeredUntil!.getTime()).toBe(t.clock.now().getTime() + 30 * MIN);
    expect((await lastNotice(a.user.id))?.type).toBe('waitlist_offer');

    // the held seat is not free for others
    const stranger = await client();
    await expect(book(stranger.user.id, s.id)).rejects.toMatchObject({ code: 'NO_SEATS' });

    const booking = await waitlist.accept(a.user.id, ea.id);
    expect(booking).toMatchObject({ status: 'booked', source: 'waitlist' });
    expect((await entryOf(ea.id)).status).toBe('accepted');
    await expectBalancesMatchLedger(t.prisma);
  });

  it('goes to the next one when the offer is not confirmed in time', async () => {
    const { s, holder, b } = await fullSession();
    const a = await client();
    const next = await client();
    const ea = await waitlist.join(a.user.id, s.id);
    t.clock.advance(1000);
    const en = await waitlist.join(next.user.id, s.id);
    await bookings.cancel(b.id, { id: holder.user.id, staff: false });

    t.clock.advance(31 * MIN);
    try {
      await expect(waitlist.accept(a.user.id, ea.id)).rejects.toMatchObject({
        code: 'OFFER_EXPIRED',
      });
      expect(await waitlist.expireOffers()).toBeGreaterThanOrEqual(1);
      expect((await entryOf(ea.id)).status).toBe('expired');
      expect((await entryOf(en.id)).status).toBe('offered');
    } finally {
      t.clock.advance(-31 * MIN - 1000);
    }
  });

  it('is booked automatically less than 2 hours before the start', async () => {
    const { s, holder, b } = await fullSession(90 * MIN);
    const a = await client();
    const ea = await waitlist.join(a.user.id, s.id);
    await bookings.cancel(b.id, { id: holder.user.id, staff: true });
    expect((await entryOf(ea.id)).status).toBe('accepted');
    const booking = await t.prisma.booking.findFirstOrThrow({
      where: { sessionId: s.id, userId: a.user.id },
    });
    expect(booking).toMatchObject({ status: 'booked', source: 'waitlist' });
    expect((await lastNotice(a.user.id))?.type).toBe('waitlist_booked');
  });

  it('skips someone without a fitting membership and tells her to buy one', async () => {
    const { s, holder, b } = await fullSession();
    const broke = await client(null);
    const ok = await client();
    const e1 = await waitlist.join(broke.user.id, s.id);
    t.clock.advance(1000);
    const e2 = await waitlist.join(ok.user.id, s.id);
    t.clock.advance(-1000);
    await bookings.cancel(b.id, { id: holder.user.id, staff: false });
    expect((await entryOf(e1.id)).status).toBe('expired');
    expect((await lastNotice(broke.user.id))?.type).toBe('waitlist_buy_membership');
    expect((await entryOf(e2.id)).status).toBe('offered');
  });

  it('skips an auto-booking that breaks a rule and moves on', async () => {
    const restore = await setSettings(t, { max_active_bookings: 1 });
    try {
      const { s, holder, b } = await fullSession(HOUR);
      const busy = await client();
      await book(busy.user.id, (await w.session(2 * DAY)).id);
      const free = await client();
      const e1 = await waitlist.join(busy.user.id, s.id);
      t.clock.advance(1000);
      const e2 = await waitlist.join(free.user.id, s.id);
      t.clock.advance(-1000);
      await bookings.cancel(b.id, { id: holder.user.id, staff: true });
      expect((await entryOf(e1.id)).status).toBe('expired');
      expect((await entryOf(e2.id)).status).toBe('accepted');
    } finally {
      await restore();
    }
  });

  it('declining an offer passes the seat on', async () => {
    const { s, holder, b } = await fullSession();
    const a = await client();
    const next = await client();
    const ea = await waitlist.join(a.user.id, s.id);
    t.clock.advance(1000);
    const en = await waitlist.join(next.user.id, s.id);
    t.clock.advance(-1000);
    await bookings.cancel(b.id, { id: holder.user.id, staff: false });
    await waitlist.leave(a.user.id, ea.id);
    expect((await entryOf(ea.id)).status).toBe('cancelled');
    expect((await entryOf(en.id)).status).toBe('offered');
    await expect(waitlist.leave(holder.user.id, en.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('queues of started classes close', async () => {
    const { s } = await fullSession(30 * MIN);
    const a = await client();
    const e = await waitlist.join(a.user.id, s.id);
    t.clock.advance(31 * MIN);
    try {
      await waitlist.expireOffers();
      expect((await entryOf(e.id)).status).toBe('expired');
    } finally {
      t.clock.advance(-31 * MIN);
    }
  });
});

describe('HTTP', () => {
  it('join, list and leave', async () => {
    const { s } = await fullSession();
    const a = await client();
    const auth = `Bearer ${await tokenFor(t, a.user)}`;
    const http = request(t.app.getHttpServer());
    const joined = await http
      .post(`/sessions/${s.id}/waitlist`)
      .set('Authorization', auth)
      .expect(201);
    expect(joined.body).toMatchObject({ status: 'waiting', position: 1 });
    const mine = await request(t.app.getHttpServer())
      .get('/me/waitlist')
      .set('Authorization', auth)
      .expect(200);
    expect(mine.body).toHaveLength(1);
    expect(mine.body[0].session).toMatchObject({ id: s.id, free: 0 });
    await request(t.app.getHttpServer())
      .delete(`/waitlist/${joined.body.id}`)
      .set('Authorization', auth)
      .expect(204);
    const offer = await request(t.app.getHttpServer())
      .post(`/waitlist/${joined.body.id}/accept`)
      .set('Authorization', auth)
      .expect(409);
    expect(offer.body.code).toBe('OFFER_EXPIRED');
  });
});
