import request from 'supertest';
import type { CampaignInput, CampaignSegment, Role } from '@elastica/shared';
import { CampaignsService } from '../src/modules/campaigns/campaigns.service.js';
import { LedgerService } from '../src/modules/memberships/ledger.service.js';
import { NotificationsService } from '../src/modules/notifications/notifications.service.js';
import type { PushMessage } from '../src/modules/notifications/push-sender.js';
import {
  DAY,
  HOUR,
  type TestApp,
  type World,
  bootApp,
  giveMembership,
  makeUser,
  makeWorld,
  setSettings,
  tokenFor,
} from './fixtures.js';

let t: TestApp;
let w: World;
let svc: CampaignsService;
let adminId: string;
const auth: Partial<Record<Role, string>> = {};
const NOON = '2026-12-14T12:00:00+05:00';

const http = () => request(t.app.getHttpServer());
const as = (role: Role) => `Bearer ${auth[role]}`;

beforeAll(async () => {
  t = await bootApp();
  t.clock.set(NOON);
  w = await makeWorld(t);
  svc = t.get(CampaignsService);
  for (const role of ['client', 'trainer', 'admin', 'owner'] as Role[]) {
    const u = await makeUser(t.prisma, [role]);
    auth[role] = await tokenFor(t, u);
    if (role === 'admin') adminId = u.id;
  }
});
afterAll(async () => {
  await t?.close();
});
beforeEach(async () => {
  t.clock.set(NOON);
  t.push.sent.length = 0;
  // each test has an audience of its own: nobody from the tests before still agrees
  await t.prisma.user.updateMany({ data: { marketingConsentAt: null } });
});

let tokenSeq = 0;
async function subscriber(opts: { locale?: 'ru' | 'kk'; push?: boolean; consent?: boolean } = {}) {
  const u = await makeUser(t.prisma, ['client'], {
    locale: opts.locale ?? 'ru',
    marketingConsentAt: opts.consent === false ? null : t.clock.now(),
  });
  let token: string | null = null;
  if (opts.push !== false) {
    token = `ExponentPushToken[c${tokenSeq++}]`;
    await t.prisma.pushToken.create({ data: { userId: u.id, token, platform: 'ios' } });
  }
  return { ...u, token };
}

const input = (over: Partial<CampaignInput> = {}): CampaignInput => ({
  titleRu: 'Новый класс',
  titleKk: 'Жаңа сабақ',
  bodyRu: 'Приходите на растяжку',
  bodyKk: 'Созылуға келіңіз',
  link: 'app:schedule',
  segment: { kind: 'all' },
  branchId: null,
  ...over,
});
const start = async (over: Partial<CampaignInput> = {}) => {
  const c = await svc.create(input(over), adminId);
  await svc.schedule(c.id, null, adminId);
  return c.id;
};
const inSegment = async (segment: CampaignSegment, branchId: string | null = null) => {
  const id = await start({ segment, branchId });
  await svc.sendDue();
  const rows = await t.prisma.campaignRecipient.findMany({ where: { campaignId: id } });
  return new Set(rows.map((r) => r.userId));
};

describe('segments', () => {
  const visit = async (
    userId: string,
    agoDays: number,
    status: 'attended' | 'booked' = 'attended',
  ) => {
    const s = await w.session(-agoDays * DAY);
    await t.prisma.booking.create({ data: { userId, sessionId: s.id, status } });
  };
  /** A membership bought `ago` days ago; `left` visits remain (corrected through the ledger). */
  const pass = async (userId: string, ago: number, patch: object = {}, left?: number) => {
    const m = await giveMembership(
      t,
      userId,
      w.types.p8.id,
      new Date(t.clock.now().getTime() - ago * DAY),
    );
    if (left !== undefined)
      await t.prisma.$transaction((tx) =>
        t.get(LedgerService).apply(tx, m.id, 'manual_adjust', {
          deltaVisits: left - m.visitsLeft!,
        }),
      );
    return t.prisma.membership.update({
      where: { id: m.id },
      data: { createdAt: new Date(t.clock.now().getTime() - ago * DAY), ...patch },
    });
  };
  const days = (n: number) => new Date(t.clock.now().getTime() + n * DAY);
  const off = (reset: () => Promise<void>) => reset();

  it('sleeping: a membership, no visits for 14 days, nothing booked', async () => {
    const reset = await setSettings(t, { marketing_max_per_week: 7 });
    const [never, long, recent, booked, fresh, frozen, noPass] = await Promise.all(
      Array.from({ length: 7 }, () => subscriber()),
    );
    for (const u of [never, long, recent, booked]) await pass(u!.id, 20);
    await visit(long!.id, 15);
    await visit(recent!.id, 13);
    await visit(booked!.id, 15);
    await visit(booked!.id, -1, 'booked');
    await pass(fresh!.id, 3);
    await pass(frozen!.id, 20, { status: 'frozen' });
    await visit(noPass!.id, 20);
    expect(await inSegment({ kind: 'sleeping' })).toEqual(new Set([never!.id, long!.id]));
    expect(await inSegment({ kind: 'sleeping', days: 10 })).toEqual(
      new Set([never!.id, long!.id, recent!.id]),
    );
    await off(reset);
  });

  it('ending: by visits or by date, but not after a renewal', async () => {
    const [few, soon, plenty, renewed] = await Promise.all(
      Array.from({ length: 4 }, () => subscriber()),
    );
    await pass(few!.id, 5, {}, 2);
    await pass(soon!.id, 25, { expiresAt: days(6) });
    await pass(plenty!.id, 5);
    await pass(renewed!.id, 25, {}, 1);
    await pass(renewed!.id, 0);
    expect(await inSegment({ kind: 'ending' })).toEqual(new Set([few!.id, soon!.id]));
  });

  it('lapsed: ended within 60 days, no new one, refunded ones do not count', async () => {
    const [ended, usedUp, longAgo, renewed, refunded] = await Promise.all(
      Array.from({ length: 5 }, () => subscriber()),
    );
    await pass(ended!.id, 40, { status: 'expired', expiresAt: days(-10) });
    await pass(usedUp!.id, 10, {}, 0);
    await pass(longAgo!.id, 120, { status: 'expired', expiresAt: days(-61) });
    await pass(renewed!.id, 40, { status: 'expired', expiresAt: days(-10) });
    await pass(renewed!.id, 1);
    await pass(refunded!.id, 40, { status: 'cancelled' });
    expect(await inSegment({ kind: 'lapsed' })).toEqual(new Set([ended!.id, usedUp!.id]));
  });

  it('newcomers: one or two visits and no membership; the branch filter', async () => {
    const [once, thrice, member] = await Promise.all(Array.from({ length: 3 }, () => subscriber()));
    await visit(once!.id, 5);
    for (const d of [3, 4, 5]) await visit(thrice!.id, d);
    await visit(member!.id, 5);
    await pass(member!.id, 6);
    const other = await makeWorld(t);
    expect(await svc.audience({ kind: 'newcomers' }, w.branch.id)).toMatchObject({ consented: 1 });
    expect(await svc.audience({ kind: 'newcomers' }, other.branch.id)).toMatchObject({ total: 0 });
    expect(await inSegment({ kind: 'newcomers' }, w.branch.id)).toEqual(new Set([once!.id]));
  });
});

describe('consent', () => {
  it('nobody gets a mailing without agreeing; the audience shows the difference', async () => {
    const yes = await subscriber({ push: false });
    const no = await subscriber({ consent: false });
    const a = await svc.audience({ kind: 'all' }, null);
    expect(a.total).toBeGreaterThanOrEqual(2);
    expect(a).toMatchObject({ consented: 1, withPush: 0 });
    const id = await start();
    await svc.sendDue();
    const got = await t.prisma.campaignRecipient.findMany({ where: { campaignId: id } });
    expect(got.map((r) => r.userId)).toEqual([yes.id]);
    expect(await t.prisma.notification.count({ where: { userId: no.id } })).toBe(0);
    expect((await svc.get(id)).audienceSize).toBe(a.total);
  });

  it('is off until she turns it on, and can be withdrawn at any time', async () => {
    const u = await makeUser(t.prisma);
    const token = `Bearer ${await tokenFor(t, u)}`;
    const patch = (marketingConsent: boolean) =>
      http().patch('/me').set('Authorization', token).send({ marketingConsent }).expect(200);
    expect((await http().get('/me').set('Authorization', token)).body.marketingConsent).toBeNull();
    expect((await patch(true)).body.marketingConsent).toBe(true);
    expect((await patch(false)).body.marketingConsent).toBe(false);
    const row = await t.prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(row.marketingConsentAt).not.toBeNull(); // the history of the answer stays
    expect(row.marketingOptOutAt).not.toBeNull();
    // an administrator cannot agree for her
    await http()
      .patch(`/admin/clients/${u.id}`)
      .set('Authorization', as('admin'))
      .send({ marketingConsent: true })
      .expect(400);
  });

  it('an opt-out after the list was made still counts', async () => {
    const [a, b] = [await subscriber(), await subscriber()];
    const id = await start();
    // the list is ready, sending breaks off before the first batch
    await (svc as unknown as { start(id: string, now: Date): Promise<void> }).start(
      id,
      t.clock.now(),
    );
    await t.prisma.user.update({
      where: { id: a.id },
      data: { marketingOptOutAt: t.clock.now() },
    });
    expect(await svc.sendDue()).toBe(1);
    expect(t.push.sent.flatMap((m) => m.tokens)).toEqual([b.token]);
    expect((await svc.get(id)).stats.skippedByReason).toEqual({ no_consent: 1 });
  });
});

describe('sending', () => {
  it('in the language of the client, with a link, to the app inbox and the phone', async () => {
    const ru = await subscriber();
    const kk = await subscriber({ locale: 'kk' });
    const noPhone = await subscriber({ push: false });
    const id = await start();
    expect(await svc.sendDue()).toBe(3);
    const push = (token: string | null) => t.push.sent.find((m) => m.tokens.includes(token!))!;
    expect(push(ru.token)).toMatchObject({ title: 'Новый класс', body: 'Приходите на растяжку' });
    expect(push(kk.token)).toMatchObject({ title: 'Жаңа сабақ', body: 'Созылуға келіңіз' });
    expect(push(ru.token).data).toMatchObject({ type: 'marketing', link: 'app:schedule' });
    const inbox = await http()
      .get('/me/notifications')
      .set('Authorization', `Bearer ${await tokenFor(t, noPhone)}`)
      .expect(200);
    expect(inbox.body[0]).toMatchObject({ type: 'marketing', title: 'Новый класс', readAt: null });

    // reading it counts as opened
    const h = `Bearer ${await tokenFor(t, noPhone)}`;
    const count = () => http().get('/me/notifications/unread-count').set('Authorization', h);
    expect((await count()).body.count).toBe(1);
    await http().post('/me/notifications/read-all').set('Authorization', h).expect(204);
    expect((await count()).body.count).toBe(0);
    const c = await svc.get(id);
    expect(c.status).toBe('sent');
    expect(c.stats).toMatchObject({ recipients: 3, sent: 3, withPush: 2, opened: 1, pending: 0 });
  });

  it('waits for the end of the quiet hours; reminders do not', async () => {
    const u = await subscriber();
    t.clock.set('2026-12-14T23:00:00+05:00');
    const id = await start();
    expect(await svc.sendDue()).toBe(0);
    const morning = '2026-12-15T04:00:00.000Z';
    expect((await svc.get(id)).quietUntil).toBe(morning);
    await t.get(NotificationsService).send([{ userId: u.id, type: 'payment_paid' }]);
    expect(t.push.sent).toHaveLength(1);
    t.clock.set(morning);
    expect(await svc.sendDue()).toBe(1);
  });

  it('starts a scheduled mailing on time, with the segment of that moment', async () => {
    await subscriber();
    const c = await svc.create(input(), adminId);
    await svc.schedule(c.id, new Date(t.clock.now().getTime() + 2 * HOUR), adminId);
    expect(await svc.sendDue()).toBe(0);
    await subscriber(); // agreed after the mailing was planned
    t.clock.advance(2 * HOUR);
    expect(await svc.sendDue()).toBe(2);
  });

  it('at most two mailings in seven days', async () => {
    await subscriber();
    for (const expected of [1, 1, 0]) {
      await start();
      expect(await svc.sendDue()).toBe(expected);
      t.clock.advance(HOUR);
    }
    t.clock.advance(7 * DAY);
    const id = await start();
    expect(await svc.sendDue()).toBe(1);
    expect((await svc.get(id)).stats.skipped).toBe(0);
  });

  it('parallel workers message everyone exactly once, over several batches', async () => {
    const people = await Promise.all(Array.from({ length: 130 }, () => subscriber()));
    const id = await start();
    const sent = await Promise.all([svc.sendDue(), svc.sendDue(), svc.sendDue()]);
    expect(sent.reduce((a, b) => a + b, 0)).toBe(130);
    const tokens = t.push.sent.flatMap((m: PushMessage) => m.tokens);
    expect(tokens).toHaveLength(130);
    expect(new Set(tokens)).toEqual(new Set(people.map((p) => p.token)));
    expect((await svc.get(id)).stats).toMatchObject({ sent: 130, pending: 0 });
    expect(await svc.sendDue()).toBe(0); // a later run repeats nothing
  });

  it('a crash after the first batch: the rest goes out later, nobody twice', async () => {
    await Promise.all(Array.from({ length: 120 }, () => subscriber()));
    const id = await start();
    const spy = vi.spyOn(t.push, 'send').mockRejectedValueOnce(new Error('process died'));
    await svc.sendDue();
    expect((await svc.get(id)).stats).toMatchObject({ sent: 100, pending: 20 });
    await svc.sendDue();
    spy.mockRestore();
    expect((await svc.get(id)).stats).toMatchObject({ sent: 120, pending: 0 });
    expect(
      await t.prisma.notification.count({ where: { campaignRecipient: { campaignId: id } } }),
    ).toBe(120);
    expect(t.push.sent).toHaveLength(20);
  });

  it('stopping halfway: the rest does not get it', async () => {
    await Promise.all(Array.from({ length: 110 }, () => subscriber()));
    const id = await start();
    const spy = vi.spyOn(t.push, 'send').mockRejectedValueOnce(new Error('pause'));
    await svc.sendDue();
    spy.mockRestore();
    const c = await svc.cancel(id, adminId);
    expect(c.status).toBe('cancelled');
    expect(await svc.sendDue()).toBe(0);
    expect((await svc.get(id)).stats).toMatchObject({
      sent: 100,
      skippedByReason: { cancelled: 10 },
    });
  });
});

describe('admin API', () => {
  const post = (path: string, body: object = {}, role: Role = 'admin') =>
    http().post(`/admin/campaigns${path}`).set('Authorization', as(role)).send(body);

  it('draft → edit → schedule → cancel; a started one cannot be edited', async () => {
    const c = (await post('', input()).expect(201)).body;
    expect(c).toMatchObject({ status: 'draft', segment: { kind: 'all' } });
    const patch = (body: object) =>
      http().patch(`/admin/campaigns/${c.id}`).set('Authorization', as('admin')).send(body);
    const e = (await patch(input({ segment: { kind: 'ending', days: 5 } })).expect(200)).body;
    expect(e.segment).toEqual({ kind: 'ending', days: 5, visits: 2 });
    const at = new Date(t.clock.now().getTime() + DAY).toISOString();
    await post(`/${c.id}/schedule`, { at: '2020-01-01T00:00:00Z' }).expect(400);
    expect((await post(`/${c.id}/schedule`, { at }).expect(200)).body.status).toBe('scheduled');
    expect((await patch(input()).expect(409)).body.code).toBe('CAMPAIGN_LOCKED');
    await post(`/${c.id}/send`).expect(409);
    expect((await post(`/${c.id}/cancel`).expect(200)).body.status).toBe('cancelled');
    await post(`/${c.id}/cancel`).expect(409);
    await http().delete(`/admin/campaigns/${c.id}`).set('Authorization', as('admin')).expect(409);
    const actions = await t.prisma.auditLog.findMany({ where: { entityId: c.id } });
    expect(actions.map((a) => a.action).sort()).toEqual(['cancel', 'create', 'schedule', 'update']);
  });

  it('a draft can be deleted; a test goes to the author only', async () => {
    const c = (await post('', input()).expect(201)).body;
    await subscriber();
    expect((await post(`/${c.id}/test`).expect(200)).body).toEqual({ devices: 0 });
    await t.prisma.pushToken.create({
      data: { userId: adminId, token: 'ExponentPushToken[admin]', platform: 'ios' },
    });
    expect((await post(`/${c.id}/test`).expect(200)).body).toEqual({ devices: 1 });
    expect(t.push.sent.map((m) => m.tokens)).toEqual([
      ['ExponentPushToken[admin]'],
      ['ExponentPushToken[admin]'],
    ]);
    await http().delete(`/admin/campaigns/${c.id}`).set('Authorization', as('admin')).expect(204);
    await http().get(`/admin/campaigns/${c.id}`).set('Authorization', as('admin')).expect(404);
  });

  it('accepts only app screens and https links', async () => {
    for (const link of ['http://x.kz', 'javascript:alert(1)', 'app:unknown', 'elastica'])
      await post('', input({ link })).expect(400);
    await post('', input({ link: 'https://instagram.com/elastica' })).expect(201);
    await post('', input({ link: null })).expect(201);
  });

  it.each(['client', 'trainer'] as Role[])('%s gets 403', async (role) => {
    await http().get('/admin/campaigns').set('Authorization', as(role)).expect(403);
    await post('', input(), role).expect(403);
    await post('/audience', { segment: { kind: 'all' }, branchId: null }, role).expect(403);
  });
});
