import type { AddressInfo } from 'node:net';
import { io, type Socket } from 'socket.io-client';
import { WS_NAMESPACES, WS_PATH, zonedDate } from '@elastica/shared';
import { BookingsService } from '../src/modules/bookings/bookings.service.js';
import { CheckinsService } from '../src/modules/checkins/checkins.service.js';
import { KioskService } from '../src/modules/checkins/kiosk.service.js';
import {
  MIN,
  type TestApp,
  type World,
  bootApp,
  giveMembership,
  makeKiosk,
  makeUser,
  makeWorld,
  tokenFor,
} from './fixtures.js';

let t: TestApp;
let w: World;
let url: string;
let kiosk: Awaited<ReturnType<typeof makeKiosk>>;
const sockets: Socket[] = [];

beforeAll(async () => {
  t = await bootApp();
  await t.app.listen(0, '127.0.0.1');
  url = `http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}`;
  w = await makeWorld(t);
  kiosk = await makeKiosk(t, w.branch.id);
});

afterEach(() => {
  for (const s of sockets.splice(0)) s.disconnect();
});

afterAll(async () => {
  await t?.close();
});

function connect(ns: string, auth: Record<string, string> = {}) {
  const s = io(`${url}${ns}`, { path: WS_PATH, transports: ['websocket'], auth, forceNew: true });
  sockets.push(s);
  return s;
}

function next<T = unknown>(s: Socket, event: string, ms = 3000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no "${event}" in ${ms} ms`)), ms);
    s.once(event, (data: T) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

const connected = (s: Socket) =>
  new Promise<void>((resolve, reject) => {
    s.once('connect', () => resolve());
    s.once('connect_error', reject);
  });

const refused = (s: Socket) =>
  new Promise<string>((resolve, reject) => {
    s.once('connect', () => reject(new Error('connected')));
    s.once('connect_error', (err) => resolve(err.message));
  });

async function client() {
  const user = await makeUser(t.prisma);
  await giveMembership(t, user.id, w.types.p8.id);
  return { user, token: await tokenFor(t, user) };
}

const book = (userId: string, sessionId: string) =>
  t.get(BookingsService).book({ userId, sessionId, source: 'app', actorId: userId });

async function kioskQr() {
  return (
    await t
      .get(KioskService)
      .issueQr({ deviceId: kiosk.device.id, branchId: w.branch.id, name: kiosk.device.name })
  ).token;
}

describe('/live: seat counters', () => {
  it('watch returns the counters, then a booking pushes the new numbers', async () => {
    const session = await w.session(3 * 60 * MIN, { capacity: 5 });
    const s = connect(WS_NAMESPACES.live);
    await connected(s);
    const ack = await s.emitWithAck('watch', { sessionIds: [session.id] });
    expect(ack).toEqual({
      ok: true,
      seats: [{ sessionId: session.id, capacity: 5, booked: 0, free: 5, waitlist: 0 }],
    });
    const event = next(s, 'seats');
    const c = await client();
    await book(c.user.id, session.id);
    expect(await event).toEqual({
      sessionId: session.id,
      capacity: 5,
      booked: 1,
      free: 4,
      waitlist: 0,
    });
  });

  it('a branch day subscription gets every session of that day; bad input is refused', async () => {
    const session = await w.session(4 * 60 * MIN);
    const s = connect(WS_NAMESPACES.live);
    await connected(s);
    expect(await s.emitWithAck('watch', {})).toEqual({ ok: false, code: 'VALIDATION_FAILED' });
    const date = zonedDate(session.startsAt, 'Asia/Almaty');
    const ack = await s.emitWithAck('watch', { branchId: w.branch.id, date });
    expect(ack.seats.map((x: { sessionId: string }) => x.sessionId)).toContain(session.id);
    const event = next<{ sessionId: string; free: number }>(s, 'seats');
    const c = await client();
    await book(c.user.id, session.id);
    expect(await event).toMatchObject({ sessionId: session.id, free: 9 });
  });
});

describe('/kiosk: rotating QR and the check-in feed', () => {
  it('refuses a connection without a valid device token', async () => {
    expect(await refused(connect(WS_NAMESPACES.kiosk))).toBe('UNAUTHORIZED');
    expect(await refused(connect(WS_NAMESPACES.kiosk, { kioskToken: 'nope' }))).toBe(
      'UNAUTHORIZED',
    );
  });

  it('sends a QR at once and a feed row for every check-in of the branch', async () => {
    const s = connect(WS_NAMESPACES.kiosk, { kioskToken: kiosk.token });
    const first = next<{ token: string }>(s, 'qr');
    await connected(s);
    expect((await first).token).toMatch(/^EK1\./);

    const user = await makeUser(t.prisma, ['client'], { firstName: 'Анна', lastName: 'Ким' });
    await giveMembership(t, user.id, w.types.p8.id);
    const session = await w.session(10 * MIN);
    await book(user.id, session.id);
    const feed = next<{ displayName: string; method: string }>(s, 'checkin');
    await t.get(CheckinsService).scan(user.id, { token: await kioskQr() });
    expect(await feed).toMatchObject({ displayName: 'Анна К.', method: 'qr' });
  });

  it('a revoked device is told and disconnected', async () => {
    const k = await makeKiosk(t, w.branch.id);
    const s = connect(WS_NAMESPACES.kiosk, { kioskToken: k.token });
    await connected(s);
    const revoked = next(s, 'revoked');
    const gone = next(s, 'disconnect');
    const admin = await makeUser(t.prisma, ['admin']);
    await t.get(KioskService).revoke(admin.id, k.device.id);
    await revoked;
    await gone;
    expect(await refused(connect(WS_NAMESPACES.kiosk, { kioskToken: k.token }))).toBe(
      'KIOSK_REVOKED',
    );
  });
});

describe('/staff: roster updates', () => {
  it('refuses clients and anonymous connections', async () => {
    const c = await client();
    expect(await refused(connect(WS_NAMESPACES.staff, { accessToken: c.token }))).toBe('FORBIDDEN');
    expect(await refused(connect(WS_NAMESPACES.staff))).toBe('UNAUTHORIZED');
  });

  it('the trainer watches her class: a check-in mark and booking changes arrive', async () => {
    const session = await w.session(10 * MIN);
    const trainer = await t.prisma.trainer.findUniqueOrThrow({
      where: { id: session.trainerId },
      include: { user: true },
    });
    const s = connect(WS_NAMESPACES.staff, { accessToken: await tokenFor(t, trainer.user) });
    await connected(s);
    expect(await s.emitWithAck('roster:watch', { sessionId: session.id })).toEqual({ ok: true });

    const other = await w.session(20 * MIN);
    expect(await s.emitWithAck('roster:watch', { sessionId: other.id })).toEqual({
      ok: false,
      code: 'FORBIDDEN',
    });

    const c = await client();
    const changed = next(s, 'roster:changed');
    const booking = await book(c.user.id, session.id);
    expect(await changed).toEqual({ sessionId: session.id });

    const mark = next(s, 'roster');
    await t.get(CheckinsService).scan(c.user.id, { token: await kioskQr() });
    expect(await mark).toMatchObject({
      sessionId: session.id,
      bookingId: booking.id,
      status: 'attended',
      checkinMethod: 'qr',
    });
  });
});
