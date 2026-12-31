import { inflateRawSync } from 'node:zlib';
import request from 'supertest';
import type { BookingStatus, Role } from '@elastica/shared';
import { csvCell } from '../src/modules/reports/export.service.js';
import {
  HOUR,
  MIN,
  type TestApp,
  type World,
  bootApp,
  makeUser,
  makeWorld,
  tokenFor,
} from './fixtures.js';

// Every report is compared with numbers counted by hand from the rows created here, inside a
// branch of its own, or with a plain recount of the tables in JavaScript.

let t: TestApp;
let w: World;
const auth: Partial<Record<Role, string>> = {};
const TZ = '+05:00'; // Asia/Almaty
const NOW = '2027-03-20T12:00:00+05:00';
const MARCH = { from: '2027-03-01', to: '2027-03-31' };

const http = () => request(t.app.getHttpServer());
const get = (path: string, query: object = {}, role: Role = 'owner') =>
  http().get(`/admin/reports/${path}`).query(query).set('Authorization', `Bearer ${auth[role]}`);
const report = async (path: string, query: object = {}) =>
  (await get(path, { ...MARCH, branchId: w.branch.id, ...query }).expect(200)).body;

beforeAll(async () => {
  t = await bootApp();
  t.clock.set(NOW);
  w = await makeWorld(t);
  for (const role of ['client', 'trainer', 'admin', 'owner'] as Role[])
    auth[role] = await tokenFor(t, await makeUser(t.prisma, [role]));
});
afterAll(async () => {
  await t?.close();
});

let lane = 0;
/** A class at a studio-local time with one booking per status. */
async function klass(
  local: string,
  statuses: BookingStatus[],
  opts: { users?: string[]; capacity?: number; cancelled?: boolean; classTypeId?: string } = {},
) {
  const startsAt = new Date(`${local}:00${TZ}`);
  const room = await t.prisma.room.create({
    data: { branchId: w.branch.id, name: `L${lane++}`, defaultCapacity: 10 },
  });
  const tu = await makeUser(t.prisma, ['trainer'], { firstName: 'Тренер', lastName: `${lane}` });
  const trainer = await t.prisma.trainer.create({ data: { userId: tu.id } });
  const s = await t.prisma.classSession.create({
    data: {
      branchId: w.branch.id,
      roomId: room.id,
      trainerId: trainer.id,
      classTypeId: opts.classTypeId ?? w.stretch.id,
      startsAt,
      endsAt: new Date(startsAt.getTime() + 55 * MIN),
      capacity: opts.capacity ?? 10,
      status: opts.cancelled ? 'cancelled' : 'scheduled',
    },
  });
  for (const [i, status] of statuses.entries()) {
    const userId = opts.users?.[i] ?? (await makeUser(t.prisma)).id;
    const b = await t.prisma.booking.create({ data: { sessionId: s.id, userId, status } });
    if (status === 'attended' && i % 2 === 0)
      await t.prisma.checkin.create({
        data: { bookingId: b.id, userId, branchId: w.branch.id, method: 'qr' },
      });
  }
  return s;
}

let orderNo = 0;
async function order(
  paidLocal: string,
  amountKzt: number,
  extra: {
    provider?: 'cash' | 'kaspi_manual';
    refundedLocal?: string;
    refundedAmountKzt?: number;
    branchId?: string | null;
    typeId?: string;
    status?: 'pending' | 'expired';
  } = {},
) {
  const paidAt = new Date(`${paidLocal}:00${TZ}`);
  return t.prisma.order.create({
    data: {
      number: `R-${Date.now()}-${orderNo++}`,
      userId: (await makeUser(t.prisma)).id,
      membershipTypeId: extra.typeId ?? w.types.p8.id,
      amountKzt,
      provider: extra.provider ?? 'cash',
      branchId: extra.branchId === undefined ? w.branch.id : extra.branchId,
      status: extra.status ?? (extra.refundedLocal ? 'refunded' : 'paid'),
      paidAt: extra.status ? null : paidAt,
      refundedAt: extra.refundedLocal ? new Date(`${extra.refundedLocal}:00${TZ}`) : null,
      refundedAmountKzt: extra.refundedAmountKzt ?? null,
      expiresAt: new Date(paidAt.getTime() + HOUR),
    },
  });
}

describe('class reports', () => {
  let regular: string;

  beforeAll(async () => {
    regular = (await makeUser(t.prisma, ['client'], { firstName: '=Анна', lastName: 'Б' })).id;
    // before March: makes `regular` a returning client
    await klass('2027-02-28T23:30', ['attended'], { users: [regular] });
    // 1 March 00:30 in the studio is still 28 February in UTC
    await klass('2027-03-01T00:30', ['attended', 'attended', 'no_show', 'late_cancel'], {
      users: [regular],
    });
    await klass('2027-03-10T19:00', ['no_show', 'late_cancel', 'cancelled', 'booked'], {
      capacity: 5,
      users: [regular],
      classTypeId: w.pilates.id,
    });
    await klass('2027-03-11T19:00', ['late_cancel'], { users: [regular] });
    await klass('2027-03-12T19:00', ['cancelled'], { cancelled: true, capacity: 50 });
    await klass('2027-03-20T11:30', ['attended'], { capacity: 50 }); // still running at NOW
    await klass('2027-03-25T19:00', ['booked'], { capacity: 50 }); // in the future
    await klass('2027-04-01T00:10', ['booked']);
  });

  it('occupancy: ended classes only, no-shows take the seat, late cancellations free it', async () => {
    const r = await report('occupancy');
    // 1, 10 and 11 March
    expect(r.totals).toEqual({ sessions: 3, capacity: 25, occupied: 5, attended: 2 });
    const pilates = r.byClassType.find((x: { id: string }) => x.id === w.pilates.id);
    expect(pilates).toMatchObject({ sessions: 1, capacity: 5, occupied: 2, attended: 0 });
    expect(r.byHour).toEqual([
      { weekday: 1, hour: 0, sessions: 1, capacity: 10, occupied: 3, attended: 2 },
      { weekday: 3, hour: 19, sessions: 1, capacity: 5, occupied: 2, attended: 0 },
      { weekday: 4, hour: 19, sessions: 1, capacity: 10, occupied: 0, attended: 0 },
    ]);
    for (const key of ['byClassType', 'byTrainer', 'byBranch', 'byHour'])
      for (const field of ['sessions', 'capacity', 'occupied', 'attended'])
        expect(
          r[key].reduce((n: number, x: Record<string, number>) => n + x[field]!, 0),
          `${key}.${field}`,
        ).toBe(r.totals[field]);
  });

  it('visits: studio days, zero days included, methods add up', async () => {
    const r = await report('visits');
    expect(r.total).toBe(3);
    expect(r.step).toBe('day');
    expect(r.points).toHaveLength(31);
    expect(r.points[0]).toEqual({ date: '2027-03-01', count: 2 });
    expect(r.points[1]).toEqual({ date: '2027-03-02', count: 0 });
    expect(Object.fromEntries(r.byMethod.map((m: never) => Object.values(m)))).toEqual({
      qr: 2,
      none: 1,
    });
    const feb = await report('visits', { from: '2027-02-28', to: '2027-02-28' });
    expect(feb.points).toEqual([{ date: '2027-02-28', count: 1 }]);
  });

  it('a long period is grouped by weeks and keeps the total', async () => {
    const r = await report('visits', { from: '2027-01-01', to: '2027-03-31' });
    expect(r.step).toBe('week');
    expect(r.points.reduce((n: number, p: { count: number }) => n + p.count, 0)).toBe(4);
    expect(r.points.find((p: { date: string }) => p.date === '2027-03-01').count).toBe(2);
    expect(r.total).toBe(4);
  });

  it('no-shows: share of kept bookings, free cancellations left out, repeat offenders', async () => {
    const r = await report('no-shows');
    expect(r.totals).toEqual({ bookings: 8, noShows: 2, lateCancels: 3 });
    expect(r.clients).toEqual([{ userId: regular, name: '=Анна Б', noShows: 1, lateCancels: 1 }]);
  });

  it('clients: active, new and returning', async () => {
    const r = await report('clients');
    expect(r).toMatchObject({ active: 3, newClients: 2, returning: 1 });
    expect(r.byVisits.map((b: { clients: number }) => b.clients)).toEqual([3, 0, 0, 0]);
  });

  it('an empty period gives zeros, not errors', async () => {
    const q = { from: '2020-01-01', to: '2020-01-05' };
    expect((await report('occupancy', q)).totals).toEqual({
      sessions: 0,
      capacity: 0,
      occupied: 0,
      attended: 0,
    });
    expect((await report('sales', q)).totals.netKzt).toBe(0);
    expect((await report('no-shows', q)).totals.bookings).toBe(0);
    await get('export', { ...q, report: 'all' }).expect(200);
  });
});

describe('sales report', () => {
  beforeAll(async () => {
    await order('2027-02-28T23:59', 1_000); // February
    await order('2027-03-01T00:01', 30_000);
    await order('2027-03-31T23:30', 20_000, { typeId: w.types.p1.id });
    await order('2027-04-01T00:00', 5_000); // April
    // paid in February, refunded in March: only the refund is March's
    await order('2027-02-10T12:00', 40_000, {
      refundedLocal: '2027-03-05T12:00',
      refundedAmountKzt: 15_000,
    });
    // paid and refunded in March, in full (amount not stored)
    await order('2027-03-06T12:00', 7_000, { refundedLocal: '2027-03-07T12:00' });
    await order('2027-03-08T12:00', 99_000, { status: 'pending' });
    await order('2027-03-08T12:00', 99_000, { status: 'expired' });
  });

  it('pays by paid_at, refunds by refunded_at, in studio days', async () => {
    const r = await report('sales');
    expect(r.totals).toEqual({
      count: 3,
      paidKzt: 57_000,
      refundCount: 2,
      refundedKzt: 22_000,
      netKzt: 35_000,
    });
    expect(r.points[0]).toEqual({ date: '2027-03-01', paidKzt: 30_000, refundedKzt: 0 });
    expect(r.points[4]).toEqual({ date: '2027-03-05', paidKzt: 0, refundedKzt: 15_000 });
    expect(r.points[30]).toEqual({ date: '2027-03-31', paidKzt: 20_000, refundedKzt: 0 });
  });

  it('branches, «online» and «unknown» add up to the total of the studio', async () => {
    await order('2027-03-02T12:00', 11_000, { branchId: null, provider: 'kaspi_manual' });
    await order('2027-03-02T12:00', 12_000, { branchId: null, provider: 'cash' });
    const r = (await get('sales', MARCH).expect(200)).body;
    const by = (key: string) => r.byBranch.find((b: { key: string }) => b.key === key);
    expect(by('online').paidKzt).toBe(11_000);
    expect(by('unknown').paidKzt).toBe(12_000);
    for (const key of ['byBranch', 'byType', 'byProvider', 'points'])
      for (const field of ['paidKzt', 'refundedKzt'])
        expect(
          r[key].reduce((n: number, x: Record<string, number>) => n + x[field]!, 0),
          `${key}.${field}`,
        ).toBe(r.totals[field]);

    // recount without the report's SQL
    const [start, end] = [new Date(`2027-03-01T00:00${TZ}`), new Date(`2027-04-01T00:00${TZ}`)];
    const inMarch = (d: Date | null) => !!d && d >= start && d < end;
    const all = await t.prisma.order.findMany({ where: { status: { in: ['paid', 'refunded'] } } });
    const paid = all.filter((o) => inMarch(o.paidAt)).reduce((n, o) => n + o.amountKzt, 0);
    const back = all
      .filter((o) => o.status === 'refunded' && inMarch(o.refundedAt))
      .reduce((n, o) => n + (o.refundedAmountKzt ?? o.amountKzt), 0);
    expect(r.totals.netKzt).toBe(paid - back);
  });

  it('a sale in the studio remembers its branch', async () => {
    const c = await makeUser(t.prisma);
    const sell = (branchId: string) =>
      http()
        .post('/admin/sales')
        .set('Authorization', `Bearer ${auth.admin}`)
        .send({ userId: c.id, typeId: w.types.p1.id, method: 'cash', branchId });
    const res = await sell(w.branch.id).expect(201);
    const o = await t.prisma.order.findUniqueOrThrow({ where: { id: res.body.order.id } });
    expect(o.branchId).toBe(w.branch.id);
    await sell(crypto.randomUUID()).expect(404);
  });
});

describe('summary', () => {
  it('repeats the numbers of the reports and compares with the period before', async () => {
    const [s, o, v, m, n, c] = await Promise.all(
      ['summary', 'occupancy', 'visits', 'sales', 'no-shows', 'clients'].map((p) => report(p)),
    );
    expect(s.current).toEqual({
      ...o.totals,
      visits: v.total,
      salesCount: m.totals.count,
      paidKzt: m.totals.paidKzt,
      refundedKzt: m.totals.refundedKzt,
      netKzt: m.totals.netKzt,
      activeClients: c.active,
      newClients: c.newClients,
      noShows: n.totals.noShows,
      lateCancels: n.totals.lateCancels,
    });
    expect(s.previousPeriod).toMatchObject({ from: '2027-01-29', to: '2027-02-28' });
    expect(s.previous).toMatchObject({ visits: 1, paidKzt: 41_000 });
  });
});

/** Minimal reader of a zip archive: file name → text. */
function unzip(buf: Buffer) {
  const files: Record<string, string> = {};
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = buf.readUInt16LE(eocd + 10); i > 0; i--) {
    const [size, nameLen, extra, comment] = [20, 28, 30, 32].map((o, k) =>
      k === 0 ? buf.readUInt32LE(p + o) : buf.readUInt16LE(p + o),
    ) as [number, number, number, number];
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const at = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(at, at + size);
    files[name] = (buf.readUInt16LE(p + 10) === 8 ? inflateRawSync(raw) : raw).toString('utf8');
    p += 46 + nameLen + extra + comment;
  }
  return files;
}

describe('export', () => {
  const download = (q: object) =>
    get('export', { ...MARCH, branchId: w.branch.id, ...q })
      .buffer(true)
      .parse((res, cb) => {
        const parts: Buffer[] = [];
        res.on('data', (d: Buffer) => parts.push(d));
        res.on('end', () => cb(null, Buffer.concat(parts)));
      });

  it('xlsx: one sheet per report, real numbers, no formulas', async () => {
    const res = await download({ report: 'all' }).expect(200);
    expect(res.headers['content-disposition']).toContain('elastica-all-2027-03-01_2027-03-31.xlsx');
    const files = unzip(res.body as Buffer);
    const names = Object.keys(files);
    expect(names.filter((n) => /worksheets\/sheet\d+\.xml$/.test(n))).toHaveLength(5);
    expect(files[names.find((n) => n.endsWith('workbook.xml'))!]).toContain('Заполняемость');
    const xml = Object.values(files).join('\n');
    const net = (await report('sales')).totals.netKzt;
    expect(xml).toContain(`<v>${net}</v>`);
    expect(xml).toContain('=Анна Б'); // as text
    expect(xml).not.toMatch(/<f[ >]/);
    expect(xml).not.toContain('+7705'); // no phones
  });

  it('csv: opens in Excel with Cyrillic, defuses formulas, is audited', async () => {
    const res = await download({ report: 'no-shows', format: 'csv' }).expect(200);
    const text = (res.body as Buffer).toString('utf8');
    expect(text.startsWith('\uFEFF')).toBe(true);
    expect(text).toContain("'=Анна Б;1;1");
    const log = await t.prisma.auditLog.findFirstOrThrow({
      where: { entity: 'report' },
      orderBy: { createdAt: 'desc' },
    });
    expect(log).toMatchObject({ action: 'export', entityId: 'no-shows' });
    const kk = await download({ report: 'sales', format: 'csv', locale: 'kk' }).expect(200);
    expect((kk.body as Buffer).toString('utf8')).toContain('Абонементтер бойынша');
  });

  it('cells: quotes, separators, decimals', () => {
    expect(csvCell('a;"b"', 'text')).toBe('"a;""b"""');
    expect(csvCell(0.125, 'percent')).toBe('12,5%');
    expect(csvCell(-5, 'money')).toBe('-5');
    expect(csvCell('@x', 'text')).toBe("'@x");
    expect(csvCell(null, 'int')).toBe('');
  });

  it('refuses all reports as one csv', async () => {
    await get('export', { ...MARCH, report: 'all', format: 'csv' }).expect(400);
  });
});

describe('access and validation', () => {
  it.each(['client', 'trainer', 'admin'] as Role[])('%s gets 403', async (role) => {
    for (const path of ['summary', 'occupancy', 'visits', 'sales', 'no-shows', 'clients'])
      await get(path, MARCH, role).expect(403);
    await get('export', { ...MARCH, report: 'sales' }, role).expect(403);
  });

  it('refuses a reversed or too long period', async () => {
    await get('sales', { from: '2027-03-02', to: '2027-03-01' }).expect(400);
    await get('sales', { from: '2026-01-01', to: '2027-03-01' }).expect(400);
    await get('sales', { from: 'x', to: '2027-03-01' }).expect(400);
  });
});
