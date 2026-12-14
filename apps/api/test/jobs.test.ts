import { Redis } from 'ioredis';
import { Queue } from 'bullmq';
import { inject } from 'vitest';
import { BookingsService } from '../src/modules/bookings/bookings.service.js';
import { JobsModule, MAINTENANCE_QUEUE } from '../src/modules/jobs/jobs.module.js';
import { JobsService } from '../src/modules/jobs/jobs.service.js';
import { MembershipsService } from '../src/modules/memberships/memberships.service.js';
import { ENV } from '../src/config/env.js';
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
} from './fixtures.js';

let t: TestApp;
let w: World;
let jobs: JobsService;
let bookings: BookingsService;

beforeAll(async () => {
  t = await bootApp();
  w = await makeWorld(t);
  jobs = t.get(JobsService);
  bookings = t.get(BookingsService);
});

afterAll(async () => {
  await t?.close();
});

const book = (userId: string, sessionId: string) =>
  bookings.book({ userId, sessionId, source: 'app', actorId: userId });
const at = (ms: number) => new Date(t.clock.now().getTime() + ms);

describe('reminders', () => {
  it('are sent once, reminder_hours before the class', async () => {
    const u = await makeUser(t.prisma);
    await giveMembership(t, u.id, w.types.p8.id);
    const b = await book(u.id, (await w.session(3 * HOUR)).id);
    await jobs.run('reminders', at(30 * MIN));
    expect(await t.prisma.notification.count({ where: { userId: u.id, type: 'reminder' } })).toBe(
      0,
    );
    await jobs.run('reminders', at(61 * MIN));
    await jobs.run('reminders', at(62 * MIN));
    const n = await t.prisma.notification.findMany({ where: { userId: u.id, type: 'reminder' } });
    expect(n).toHaveLength(1);
    expect(n[0]!.data).toMatchObject({ bookingId: b.id });
  });
});

describe('no-shows', () => {
  it('30 minutes after the end a booking without check-in burns the visit', async () => {
    const u = await makeUser(t.prisma);
    const m = await giveMembership(t, u.id, w.types.p8.id);
    const s = await w.session(HOUR, { durationMin: 60 });
    const b = await book(u.id, s.id);
    await bookings.markNoShows(at(2 * HOUR + 29 * MIN));
    expect((await t.prisma.booking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe(
      'booked',
    );
    await bookings.markNoShows(at(2 * HOUR + 31 * MIN));
    expect((await t.prisma.booking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe(
      'no_show',
    );
    expect(await t.prisma.membership.findUniqueOrThrow({ where: { id: m.id } })).toMatchObject({
      visitsLeft: 7,
      reserved: 0,
    });
    expect(
      await t.prisma.notification.count({ where: { userId: u.id, type: 'booking_no_show' } }),
    ).toBe(1);
  });

  it('only release the reserve when no_show_burns is off', async () => {
    const restore = await setSettings(t, { no_show_burns: false });
    try {
      const u = await makeUser(t.prisma);
      const m = await giveMembership(t, u.id, w.types.p8.id);
      const b = await book(u.id, (await w.session(HOUR)).id);
      await bookings.markNoShows(at(3 * HOUR));
      expect((await t.prisma.booking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe(
        'no_show',
      );
      expect(await t.prisma.membership.findUniqueOrThrow({ where: { id: m.id } })).toMatchObject({
        visitsLeft: 8,
        reserved: 0,
      });
    } finally {
      await restore();
    }
  });

  it('warn when the balance gets low', async () => {
    const u = await makeUser(t.prisma);
    const m = await giveMembership(t, u.id, w.types.p8.id);
    const admin = await makeUser(t.prisma, ['admin']);
    await t.get(MembershipsService).manualAdjust(admin.id, m.id, -5, 'test'); // 3 left
    await book(u.id, (await w.session(HOUR)).id);
    await bookings.markNoShows(at(3 * HOUR));
    expect(
      await t.prisma.notification.count({ where: { userId: u.id, type: 'visits_left_low' } }),
    ).toBe(1);
  });
});

describe('runAll', () => {
  it('runs every job and keeps balances equal to the ledger', async () => {
    const out = await jobs.runAll(at(DAY));
    expect(Object.keys(out)).toEqual(expect.arrayContaining(Object.keys(jobs.jobs)));
    await expectBalancesMatchLedger(t.prisma);
    await expect(jobs.run('nope')).rejects.toThrow('Unknown job');
  });
});

describe('BullMQ wiring', () => {
  it('registers a repeatable scheduler for every job', async () => {
    const env = { ...t.app.get(ENV), JOBS_ENABLED: true };
    const mod = new JobsModule(jobs, env);
    await mod.onApplicationBootstrap();
    try {
      const queue = new Queue(MAINTENANCE_QUEUE, {
        connection: new Redis(inject('redisUrl'), { maxRetriesPerRequest: null }),
      });
      const schedulers = await queue.getJobSchedulers();
      expect(schedulers.map((s) => s.key).sort()).toEqual(Object.keys(jobs.jobs).sort());
      await queue.obliterate({ force: true });
      await queue.close();
    } finally {
      await mod.onApplicationShutdown();
    }
  });
});
