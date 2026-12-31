import { type IncomingMessage, type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ExpoPushSender } from '../src/modules/notifications/expo-push-sender.js';
import { PushSender } from '../src/modules/notifications/push-sender.js';
import { ReceiptsService } from '../src/modules/notifications/receipts.service.js';
import { NotificationsService } from '../src/modules/notifications/notifications.service.js';
import { CampaignsService } from '../src/modules/campaigns/campaigns.service.js';
import { DAY, MIN, type TestApp, bootApp, makeUser } from './fixtures.js';

// A small imitation of the Expo push service, by the documented request and answer formats.

let t: TestApp;
let server: Server;
let expo: ExpoPushSender;
let requests: Array<{ path: string; auth?: string; body: never }> = [];
let failures: number[] = []; // HTTP statuses to answer first
let delayMs = 0;
const receipts: Record<string, object> = {};
let seq = 0;

const read = async (req: IncomingMessage) => {
  const parts: Buffer[] = [];
  for await (const c of req) parts.push(c as Buffer);
  return JSON.parse(Buffer.concat(parts).toString());
};

beforeAll(async () => {
  server = createServer(async (req, res) => {
    const body = await read(req);
    requests.push({ path: req.url!, auth: req.headers.authorization, body: body as never });
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    const fail = failures.shift();
    if (fail) return void res.writeHead(fail).end('{}');
    const data =
      req.url === '/push/send'
        ? (body as Array<{ to: string }>).map((m) =>
            m.to.includes('dead')
              ? { status: 'error', message: 'x', details: { error: 'DeviceNotRegistered' } }
              : { status: 'ok', id: `ticket-${seq++}` },
          )
        : Object.fromEntries(
            (body as { ids: string[] }).ids.flatMap((id) =>
              receipts[id] ? [[id, receipts[id]]] : [],
            ),
          );
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ data }));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  expo = new ExpoPushSender({ baseUrl, accessToken: 'secret', retryMs: 5 });
  t = await bootApp((b) => b.overrideProvider(PushSender).useValue(expo));
  t.clock.set('2026-12-14T12:00:00+05:00');
});
afterAll(async () => {
  await t?.close();
  server?.close();
});
beforeEach(() => {
  requests = [];
  failures = [];
  delayMs = 0;
});

const device = async (token: string) => {
  const u = await makeUser(t.prisma, ['client'], { marketingConsentAt: new Date() });
  await t.prisma.pushToken.create({ data: { userId: u.id, token, platform: 'ios' } });
  return u;
};

describe('Expo push service', () => {
  it('sends at most 100 messages in a request, with the access token', async () => {
    const res = await expo.send(
      Array.from({ length: 250 }, (_, i) => ({ tokens: [`tok-${i}`], title: 'T', body: 'B' })),
    );
    expect(requests.map((r) => (r.body as unknown[]).length)).toEqual([100, 100, 50]);
    expect(requests[0]!.auth).toBe('Bearer secret');
    expect(res.every((r) => r.ok && r.ticketId)).toBe(true);
    expect(res[249]!.message).toBe(249);
  });

  it('waits and repeats on 429, gives up on 400 without throwing', async () => {
    failures = [429, 503];
    expect((await expo.send([{ tokens: ['a'], title: 'T', body: 'B' }]))[0]!.ok).toBe(true);
    expect(requests).toHaveLength(3);
    failures = [400];
    expect((await expo.send([{ tokens: ['a'], title: 'T', body: 'B' }]))[0]).toMatchObject({
      ok: false,
      error: 'HTTP_400',
    });
    expect(requests).toHaveLength(4);
  });

  it('a slow or failing service does not hold up the action', async () => {
    const u = await device('slow-1');
    delayMs = 700;
    failures = [500];
    const before = Date.now();
    await t.get(NotificationsService).send([{ userId: u.id, type: 'payment_paid' }]);
    expect(Date.now() - before).toBeLessThan(500);
    await t.get(NotificationsService).onApplicationShutdown();
    const n = await t.prisma.notification.findFirstOrThrow({ where: { userId: u.id } });
    expect(n.sentAt).toBeNull(); // still in the app's list
  });

  it('forgets a device that uninstalled the app', async () => {
    await device('dead-1');
    const u = await t.prisma.pushToken.findUniqueOrThrow({ where: { token: 'dead-1' } });
    await t.get(NotificationsService).send([{ userId: u.userId, type: 'payment_paid' }]);
    await t.get(NotificationsService).onApplicationShutdown();
    expect(await t.prisma.pushToken.count({ where: { token: 'dead-1' } })).toBe(0);
  });

  it('receipts: delivered, failed and gone devices, then old tickets are cleaned up', async () => {
    await t.prisma.user.updateMany({ data: { marketingConsentAt: null } });
    await t.prisma.pushTicket.deleteMany();
    const [a, b] = [await device('ok-1'), await device('gone-1')];
    const c = await t.get(CampaignsService);
    const author = await makeUser(t.prisma, ['admin']);
    const text = { titleRu: 'Р', titleKk: 'К', bodyRu: 'р', bodyKk: 'к' };
    const m = await c.create(
      { ...text, link: null, segment: { kind: 'all' }, branchId: null },
      author.id,
    );
    await c.schedule(m.id, null, author.id);
    expect(await c.sendDue()).toBe(2);
    expect((await c.get(m.id)).stats).toMatchObject({ withPush: 2, delivered: 0 });

    const svc = t.get(ReceiptsService);
    expect(await svc.check()).toBe(0); // too early to ask
    const tickets = await t.prisma.pushTicket.findMany();
    const of = (token: string) => tickets.find((x) => x.token === token)!.ticketId;
    receipts[of('ok-1')] = { status: 'ok' };
    receipts[of('gone-1')] = { status: 'error', details: { error: 'DeviceNotRegistered' } };
    t.clock.advance(16 * MIN);
    expect(await svc.check()).toBe(2);
    expect((await c.get(m.id)).stats).toMatchObject({ delivered: 1, pushFailed: 1 });
    expect(await t.prisma.pushToken.count({ where: { userId: a.id } })).toBe(1);
    expect(await t.prisma.pushToken.count({ where: { userId: b.id } })).toBe(0);
    t.clock.advance(8 * DAY);
    await svc.check();
    expect(await t.prisma.pushTicket.count()).toBe(0);
  });
});
