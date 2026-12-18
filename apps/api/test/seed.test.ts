import { DEFAULT_SETTINGS, zonedDate } from '@elastica/shared';
import { BRANCHES, WEEKLY_TEMPLATE } from '../prisma/seed/data.js';
import { seed, sumLedger } from '../prisma/seed/seed.js';
import { TEST_QR_KEY, testPrisma } from './helpers.js';

const prisma = testPrisma();
const NOW = new Date('2026-12-14T03:00:00Z'); // Monday 08:00 in Almaty

beforeAll(async () => {
  await seed(prisma, { qrEncKey: TEST_QR_KEY, now: NOW });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('seed (CLAUDE.md, stage 0; real studio schedule)', () => {
  it('creates the studio branches, trainers and class types and the demo volumes', async () => {
    expect(await prisma.branch.count()).toBe(2);
    expect(await prisma.trainer.count()).toBe(11);
    expect(await prisma.classType.count()).toBe(10);
    expect(await prisma.membershipType.count()).toBe(6);
    expect(await prisma.user.count({ where: { roles: { has: 'client' } } })).toBe(20);
  });

  it('has a schedule for each of the next 14 studio days', async () => {
    const upcoming = await prisma.classSession.findMany({
      where: { startsAt: { gte: NOW } },
      select: { startsAt: true },
    });
    const days = new Set(upcoming.map((s) => zonedDate(s.startsAt, 'Asia/Almaty')));
    expect(days.size).toBe(14);
  });

  it('creates one template per weekday and class of the studio schedule', async () => {
    const expected = WEEKLY_TEMPLATE.reduce((n, r) => n + r.weekdays.length, 0);
    expect(await prisma.scheduleTemplate.count()).toBe(expected);
    // Nazhimedenova: Mon/Wed/Fri 13, Tue/Thu 10, Sat 7, Sun 9; Baitursynova: 7, 4, 6, 4
    expect(expected).toBe(13 * 3 + 10 * 2 + 7 + 9 + 7 * 3 + 4 * 2 + 6 + 4);
  });

  it('puts every session in the branch of its room', async () => {
    const rows = await prisma.classSession.findMany({
      select: { branchId: true, room: { select: { branchId: true } } },
    });
    for (const r of rows) expect(r.branchId).toBe(r.room.branchId);
    const perBranch = await prisma.classSession.groupBy({ by: ['branchId'], _count: true });
    expect(perBranch).toHaveLength(BRANCHES.length);
  });

  it('pairs a kiosk in every branch', async () => {
    const paired = await prisma.kioskDevice.findMany({ where: { pairedAt: { not: null } } });
    expect(new Set(paired.map((k) => k.branchId)).size).toBe(BRANCHES.length);
  });

  it('writes every business-rule default to settings', async () => {
    const keys = (await prisma.setting.findMany({ where: { branchId: null } })).map((s) => s.key);
    expect(keys.sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort());
  });

  it('keeps membership balances equal to the ledger sum', async () => {
    const memberships = await prisma.membership.findMany();
    expect(memberships.length).toBeGreaterThan(0);
    for (const m of memberships) {
      const sum = await sumLedger(prisma, m.id);
      if (m.visitsTotal !== null) expect(m.visitsLeft).toBe(sum.visits);
      expect(m.reserved).toBe(sum.reserved);
    }
  });

  it('never overbooks a session', async () => {
    const rows = await prisma.$queryRaw<{ over: bigint }[]>`
      SELECT count(*) AS over FROM (
        SELECT s.id FROM class_sessions s
        JOIN bookings b ON b.session_id = s.id AND b.status IN ('booked', 'attended')
        GROUP BY s.id, s.capacity HAVING count(*) > s.capacity
      ) t`;
    expect(Number(rows[0]?.over)).toBe(0);
  });

  it('is repeatable: a second run gives the same counts', async () => {
    const before = await prisma.booking.count();
    await seed(prisma, { qrEncKey: TEST_QR_KEY, now: NOW });
    expect(await prisma.booking.count()).toBe(before);
    expect(await prisma.user.count()).toBe(33);
  });
});

describe('database constraints', () => {
  it('rejects a second active booking for the same client and session', async () => {
    const b = await prisma.booking.findFirstOrThrow({ where: { status: 'booked' } });
    await expect(
      prisma.booking.create({
        data: { sessionId: b.sessionId, userId: b.userId, status: 'booked' },
      }),
    ).rejects.toThrow();
  });

  it('allows re-booking after a cancellation', async () => {
    const b = await prisma.booking.findFirstOrThrow({ where: { status: 'booked' } });
    await prisma.booking.update({ where: { id: b.id }, data: { status: 'cancelled' } });
    const again = await prisma.booking.create({
      data: { sessionId: b.sessionId, userId: b.userId, status: 'booked' },
    });
    expect(again.id).not.toBe(b.id);
  });

  it('rejects overlapping sessions in the same room', async () => {
    const s = await prisma.classSession.findFirstOrThrow({ where: { status: 'scheduled' } });
    const otherTrainer = await prisma.trainer.findFirstOrThrow({
      where: { id: { not: s.trainerId } },
    });
    await expect(
      prisma.classSession.create({
        data: {
          branchId: s.branchId,
          classTypeId: s.classTypeId,
          trainerId: otherTrainer.id,
          roomId: s.roomId,
          startsAt: new Date(s.startsAt.getTime() + 10 * 60000),
          endsAt: new Date(s.endsAt.getTime() + 10 * 60000),
          capacity: 5,
        },
      }),
    ).rejects.toThrow();
  });

  it('rejects overlapping sessions for the same trainer', async () => {
    const s = await prisma.classSession.findFirstOrThrow({ where: { status: 'scheduled' } });
    const otherRoom = await prisma.room.findFirstOrThrow({ where: { id: { not: s.roomId } } });
    await expect(
      prisma.classSession.create({
        data: {
          branchId: s.branchId,
          classTypeId: s.classTypeId,
          trainerId: s.trainerId,
          roomId: otherRoom.id,
          startsAt: s.startsAt,
          endsAt: s.endsAt,
          capacity: 5,
        },
      }),
    ).rejects.toThrow();
  });

  it('rejects a duplicate global setting key', async () => {
    await expect(
      prisma.setting.create({ data: { key: 'free_cancel_hours', value: 6 } }),
    ).rejects.toThrow();
  });

  it('rejects a negative reserved balance', async () => {
    const m = await prisma.membership.findFirstOrThrow();
    await expect(
      prisma.membership.update({ where: { id: m.id }, data: { reserved: -1 } }),
    ).rejects.toThrow();
  });
});
