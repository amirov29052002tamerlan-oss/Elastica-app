import request from 'supertest';
import { BookingsService } from '../src/modules/bookings/bookings.service.js';
import { ScheduleService } from '../src/modules/schedule/schedule.service.js';
import { WaitlistService } from '../src/modules/waitlist/waitlist.service.js';
import {
  DAY,
  HOUR,
  type TestApp,
  type World,
  bootApp,
  expectBalancesMatchLedger,
  giveMembership,
  makeUser,
  makeWorld,
  tokenFor,
} from './fixtures.js';

let t: TestApp;
let w: World;
let schedule: ScheduleService;
let bookings: BookingsService;
let adminAuth: string;
const http = () => request(t.app.getHttpServer());

beforeAll(async () => {
  t = await bootApp();
  w = await makeWorld(t);
  schedule = t.get(ScheduleService);
  bookings = t.get(BookingsService);
  const admin = await makeUser(t.prisma, ['admin']);
  adminAuth = `Bearer ${await tokenFor(t, admin)}`;
});

afterAll(async () => {
  await t?.close();
});

const book = (userId: string, sessionId: string) =>
  bookings.book({ userId, sessionId, source: 'app', actorId: userId });

describe('GET /sessions', () => {
  it('shows free seats and filters by class type, trainer, time of day and free seats', async () => {
    // 2026-12-15 Almaty: 07:00 morning, 13:00 day, 19:00 evening (UTC+5)
    const mk = (iso: string, capacity: number, classTypeId = w.stretch.id) =>
      t.prisma.classSession.create({
        data: {
          branchId: w.branch.id,
          classTypeId,
          trainerId: w.trainer.id,
          roomId: w.room.id,
          startsAt: new Date(iso),
          endsAt: new Date(new Date(iso).getTime() + HOUR),
          capacity,
        },
      });
    const morning = await mk('2026-12-15T02:00:00Z', 2);
    const day = await mk('2026-12-15T08:00:00Z', 1, w.pilates.id);
    const evening = await mk('2026-12-15T14:00:00Z', 5);
    const u = await makeUser(t.prisma);
    await giveMembership(t, u.id, w.types.unlim.id);
    const b = await book(u.id, day.id);

    const q = `branchId=${w.branch.id}&from=2026-12-15T00:00:00Z&to=2026-12-16T00:00:00Z`;
    const all = await http().get(`/sessions?${q}`).expect(200);
    expect(all.body.map((s: { id: string }) => s.id)).toEqual([morning.id, day.id, evening.id]);
    expect(all.body[1]).toMatchObject({
      capacity: 1,
      booked: 1,
      free: 0,
      myBookingId: null,
      durationMin: 60,
    });

    const pil = await http().get(`/sessions?${q}&classTypeIds=${w.pilates.id}`).expect(200);
    expect(pil.body.map((s: { id: string }) => s.id)).toEqual([day.id]);
    const eve = await http().get(`/sessions?${q}&daypart=evening`).expect(200);
    expect(eve.body.map((s: { id: string }) => s.id)).toEqual([evening.id]);
    const free = await http().get(`/sessions?${q}&onlyFree=true`).expect(200);
    expect(free.body.map((s: { id: string }) => s.id)).toEqual([morning.id, evening.id]);
    const byTrainer = await http().get(`/sessions?${q}&trainerIds=${w.trainer2.id}`).expect(200);
    expect(byTrainer.body).toEqual([]);

    const mine = await http()
      .get(`/sessions?${q}`)
      .set('Authorization', `Bearer ${await tokenFor(t, u)}`)
      .expect(200);
    expect(mine.body[1].myBookingId).toBe(b.id);
  });

  it('defaults to the open booking window', async () => {
    const far = await w.session(20 * DAY);
    const near = await w.session(2 * DAY);
    const res = await http().get(`/sessions?branchId=${w.branch.id}`).expect(200);
    const ids = res.body.map((s: { id: string }) => s.id);
    expect(ids).toContain(near.id);
    expect(ids).not.toContain(far.id);
  });

  it('session detail tells which membership a booking would use', async () => {
    const s = await w.session(DAY);
    const anon = await http().get(`/sessions/${s.id}`).expect(200);
    expect(anon.body).toMatchObject({
      membershipToUse: null,
      freeCancelHours: 12,
      myWaitlistEntryId: null,
    });
    const u = await makeUser(t.prisma);
    const m = await giveMembership(t, u.id, w.types.p8.id);
    const res = await http()
      .get(`/sessions/${s.id}`)
      .set('Authorization', `Bearer ${await tokenFor(t, u)}`)
      .expect(200);
    expect(res.body.membershipToUse).toMatchObject({ id: m.id, visitsLeft: 8 });
    expect(res.body.classType.nameRu).toBe('Стретчинг');
    await http().get('/sessions/00000000-0000-4000-8000-000000000000').expect(404);
  });

  it('shows the caller in the waitlist', async () => {
    const s = await w.session(DAY, { capacity: 1 });
    const a = await makeUser(t.prisma);
    await giveMembership(t, a.id, w.types.p8.id);
    await book(a.id, s.id);
    const b = await makeUser(t.prisma);
    const e = await t.get(WaitlistService).join(b.id, s.id);
    const res = await http()
      .get(`/sessions/${s.id}`)
      .set('Authorization', `Bearer ${await tokenFor(t, b)}`)
      .expect(200);
    expect(res.body).toMatchObject({ myWaitlistEntryId: e.id, free: 0, waitlist: 1 });
  });
});

describe('staff: sessions', () => {
  it('creates a session and refuses a double-booked room or trainer', async () => {
    const body = {
      classTypeId: w.stretch.id,
      trainerId: w.trainer.id,
      roomId: w.room2.id,
      startsAt: '2026-12-20T14:00:00Z',
      durationMin: 60,
    };
    const r = await http().post('/sessions').set('Authorization', adminAuth).send(body).expect(201);
    expect(r.body).toMatchObject({ capacity: 6, free: 6 });
    const clash = await http()
      .post('/sessions')
      .set('Authorization', adminAuth)
      .send({ ...body, startsAt: '2026-12-20T14:30:00Z' })
      .expect(409);
    expect(clash.body.code).toBe('SCHEDULE_CONFLICT');
    const trainerClash = await http()
      .post('/sessions')
      .set('Authorization', adminAuth)
      .send({ ...body, roomId: w.room.id })
      .expect(409);
    expect(trainerClash.body.code).toBe('SCHEDULE_CONFLICT');
  });

  it('moves a session and notifies booked clients; capacity cannot drop below bookings', async () => {
    const s = await w.session(2 * DAY, { capacity: 2 });
    const u = await makeUser(t.prisma);
    await giveMembership(t, u.id, w.types.p8.id);
    await book(u.id, s.id);
    const newStart = new Date(s.startsAt.getTime() + HOUR).toISOString();
    const r = await http()
      .patch(`/sessions/${s.id}`)
      .set('Authorization', adminAuth)
      .send({ startsAt: newStart })
      .expect(200);
    expect(r.body.startsAt).toBe(newStart);
    expect(
      await t.prisma.notification.count({ where: { userId: u.id, type: 'session_moved' } }),
    ).toBe(1);
    const low = await http()
      .patch(`/sessions/${s.id}`)
      .set('Authorization', adminAuth)
      .send({ capacity: 0 })
      .expect(400);
    expect(low.body.code).toBe('VALIDATION_FAILED');
    await http()
      .patch(`/sessions/${s.id}`)
      .set('Authorization', adminAuth)
      .send({ capacity: 1 })
      .expect(200);
  });

  it('capacity below booked seats is refused; more capacity goes to the waitlist', async () => {
    const s = await w.session(2 * DAY, { capacity: 1 });
    const a = await makeUser(t.prisma);
    await giveMembership(t, a.id, w.types.p8.id);
    await book(a.id, s.id);
    const b = await makeUser(t.prisma);
    await giveMembership(t, b.id, w.types.p8.id);
    const e = await t.get(WaitlistService).join(b.id, s.id);
    const res = await schedule.update(s.id, { capacity: 2 }, a.id);
    expect(res.capacity).toBe(2);
    expect((await t.prisma.waitlistEntry.findUniqueOrThrow({ where: { id: e.id } })).status).toBe(
      'offered',
    );
    const s2 = await w.session(3 * DAY, { capacity: 2 });
    await book(a.id, s2.id);
    await book(b.id, s2.id);
    await expect(schedule.update(s2.id, { capacity: 1 }, a.id)).rejects.toMatchObject({
      code: 'CAPACITY_BELOW_BOOKED',
    });
  });

  it('cancelling a session releases reserves, refunds write-offs and notifies', async () => {
    const s = await w.session(3 * HOUR, { capacity: 5 });
    const booked = await makeUser(t.prisma);
    const mb = await giveMembership(t, booked.id, w.types.p8.id);
    await book(booked.id, s.id);
    const late = await makeUser(t.prisma);
    const ml = await giveMembership(t, late.id, w.types.p8.id);
    const lb = await book(late.id, s.id);
    await bookings.cancel(lb.id, { id: late.id, staff: false }, { confirmLate: true });
    const waiting = await makeUser(t.prisma);
    await t.prisma.waitlistEntry.create({ data: { sessionId: s.id, userId: waiting.id } });

    const r = await http()
      .post(`/sessions/${s.id}/cancel`)
      .set('Authorization', adminAuth)
      .send({ reason: 'болезнь тренера' })
      .expect(200);
    expect(r.body.cancelledBookings).toBe(1);
    expect(await t.prisma.membership.findUniqueOrThrow({ where: { id: mb.id } })).toMatchObject({
      visitsLeft: 8,
      reserved: 0,
    });
    expect(await t.prisma.membership.findUniqueOrThrow({ where: { id: ml.id } })).toMatchObject({
      visitsLeft: 8,
      reserved: 0,
    });
    expect(
      await t.prisma.notification.count({
        where: { userId: booked.id, type: 'session_cancelled' },
      }),
    ).toBe(1);
    expect(
      (await t.prisma.waitlistEntry.findFirstOrThrow({ where: { sessionId: s.id } })).status,
    ).toBe('cancelled');
    // cancelling twice changes nothing
    await http()
      .post(`/sessions/${s.id}/cancel`)
      .set('Authorization', adminAuth)
      .send({ reason: 'again' })
      .expect(200);
    await expectBalancesMatchLedger(t.prisma);
    const upd = await http()
      .patch(`/sessions/${s.id}`)
      .set('Authorization', adminAuth)
      .send({ capacity: 3 })
      .expect(422);
    expect(upd.body.code).toBe('SESSION_CANCELLED');
  });

  it('a client cannot manage the schedule', async () => {
    const c = await makeUser(t.prisma);
    await http()
      .post('/sessions')
      .set('Authorization', `Bearer ${await tokenFor(t, c)}`)
      .send({})
      .expect(403);
  });
});

describe('templates', () => {
  it('generate sessions for the booking window once', async () => {
    const res = await http()
      .post('/schedule-templates')
      .set('Authorization', adminAuth)
      .send({
        classTypeId: w.pilates.id,
        trainerId: w.trainer2.id,
        roomId: w.room2.id,
        weekdays: [1, 3],
        startTime: '07:00',
        durationMin: 50,
        validFrom: '2026-12-01',
        validTo: '2026-12-31',
      })
      .expect(201);
    expect(res.body).toHaveLength(2);
    const ids = res.body.map((x: { id: string }) => x.id);
    // window 14.12 08:00 .. 28.12: Mon 21, 28 and Wed 16, 23 (Mon 14 07:00 already passed)
    const count = () => t.prisma.classSession.count({ where: { templateId: { in: ids } } });
    expect(await count()).toBe(4);
    await schedule.generateFromTemplates();
    expect(await count()).toBe(4);

    const list = await http()
      .get('/schedule-templates')
      .set('Authorization', adminAuth)
      .expect(200);
    expect(list.body.length).toBeGreaterThanOrEqual(2);
    const upd = await http()
      .patch(`/schedule-templates/${ids[0]}`)
      .set('Authorization', adminAuth)
      .send({ validTo: null })
      .expect(200);
    expect(upd.body.validTo).toBeNull();
  });

  it('completes ended sessions', async () => {
    const s = await w.session(-3 * HOUR);
    expect(await schedule.completeEnded()).toBeGreaterThanOrEqual(1);
    expect((await t.prisma.classSession.findUniqueOrThrow({ where: { id: s.id } })).status).toBe(
      'completed',
    );
  });
});
