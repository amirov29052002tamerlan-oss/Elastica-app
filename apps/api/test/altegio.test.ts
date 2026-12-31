import { randomInt } from 'node:crypto';
import { Redis } from 'ioredis';
import request from 'supertest';
import { inject } from 'vitest';
import type { AltegioImportReport, Role } from '@elastica/shared';
import { BookingsService } from '../src/modules/bookings/bookings.service.js';
import {
  AltegioApi,
  AltegioError,
} from '../src/modules/integrations/altegio/client/altegio-client.js';
import { AltegioRateLimiter } from '../src/modules/integrations/altegio/client/rate-limiter.js';
import { ALTEGIO_OPTIONS } from '../src/modules/integrations/altegio/altegio.gateway.js';
import { AltegioImportService } from '../src/modules/integrations/altegio/import/import.service.js';
import { AltegioSyncService } from '../src/modules/integrations/altegio/mirror/sync.service.js';
import { AltegioReconcileService } from '../src/modules/integrations/altegio/reconcile/reconcile.service.js';
import { MembershipsService } from '../src/modules/memberships/memberships.service.js';
import {
  AltegioMock,
  MOCK_CHAIN,
  MOCK_TOKENS,
  type MockMembership,
  type MockMembershipType,
} from './altegio-mock.js';
import {
  HOUR,
  MIN,
  type TestApp,
  type World,
  bootApp,
  expectBalancesMatchLedger,
  makeUser,
  makeWorld,
  setSettings,
  tokenFor,
} from './fixtures.js';

// Stage 6 (CLAUDE.md «Интеграция с Altegio»): import with a dry run, mirror queue,
// nightly reconciliation, rate limit, no personal data in logs. All against AltegioMock.

const ENV_KEYS = [
  'ALTEGIO_BASE_URL',
  'ALTEGIO_PARTNER_TOKEN',
  'ALTEGIO_USER_TOKEN',
  'ALTEGIO_API_KEY',
  'ALTEGIO_CHAIN_ID',
] as const;

let t: TestApp;
let w: World;
let mock: AltegioMock;
let restoreSettings: () => Promise<void>;
const auth: Partial<Record<Role, string>> = {};
const http = () => request(t.app.getHttpServer());

const LOC = String(randomInt(100_000, 999_999));
const tag = LOC; // unique names: the test database is shared with other test files
const ids = {
  svcPilates: 11_000 + randomInt(1000),
  svcBarre: 12_000 + randomInt(1000),
  staffAra: 21_000 + randomInt(1000),
  staffDana: 22_000 + randomInt(1000),
  staffGone: 23_000 + randomInt(1000),
};

const state = {
  pilatesId: '',
  c1Phone: '',
  c1UserId: '',
  c2Phone: '',
  e1SessionId: '',
  m1: 0,
};

function phoneDigits(e164: string) {
  return e164.slice(2); // 10 digits
}

function membershipType(id: number, title: string, extra: Partial<MockMembershipType> = {}) {
  return {
    id,
    title,
    cost: 40_000,
    period: 1,
    period_unit_id: 3,
    allow_freeze: true,
    freeze_limit: 2,
    freeze_limit_unit_id: 2,
    is_united_balance: true,
    is_united_balance_unlimited: false,
    united_balance_services_count: 8,
    expiration_type_id: 1,
    is_archived: false,
    balance_container: { links: [{ count: 8, service: { id: ids.svcPilates, title: 'P' } }] },
    ...extra,
  } satisfies MockMembershipType;
}

function membership(
  id: number,
  phone: string,
  type: MockMembershipType,
  extra: Partial<MockMembership> = {},
): MockMembership {
  return {
    id,
    number: `N${id}`,
    phone,
    is_frozen: false,
    freeze_period: 0,
    created_date: '2026-12-01 10:00:00',
    activated_date: '2026-12-01 10:00:00',
    expiration_date: '2026-12-31 23:59:59',
    is_united_balance: type.is_united_balance,
    is_united_balance_unlimited: type.is_united_balance_unlimited,
    united_balance_services_count: 5,
    balance_container: structuredClone(type.balance_container),
    type,
    ...extra,
  };
}

/** Altegio data around the test world: see each line for what the import should do. */
async function seedAltegio() {
  const l = mock.location(LOC);
  l.services = [
    { id: ids.svcPilates, title: `Пилатес ${tag}`, category_id: 5 }, // linked by name
    { id: ids.svcBarre, title: `Барре ${tag}`, category_id: 5 }, // created
  ];
  l.team = [
    { id: ids.staffAra, name: `Арайлым${tag}` }, // linked by first name
    { id: ids.staffDana, name: `Дана${tag} Ким` }, // created, without a phone
    { id: ids.staffGone, name: 'Уволена', dismissal_date: '2026-01-01' }, // skipped
  ];
  l.clients = [
    {
      id: 501,
      name: 'Анна',
      surname: 'Ким',
      phone: `8${phoneDigits(state.c1Phone)}`,
      birth_day: 3,
      birth_month: 4,
      birth_year: 1995,
    }, // linked
    {
      id: 502,
      name: 'Мадина Сапарова',
      phone: `+7 (${state.c2Phone.slice(2, 5)}) ${state.c2Phone.slice(5)}`,
    }, // created
    { id: 503, name: 'Без телефона', phone: null }, // problem no_phone
    { id: 504, name: 'Дубль', phone: state.c2Phone }, // problem duplicate_phone
    { id: 505, name: 'Плохой', phone: '12345' }, // problem bad_phone
  ];
  const t1 = membershipType(31, `8 занятий ${tag}`);
  const t2 = membershipType(32, `Безлимит ${tag}`, {
    is_united_balance: false,
    is_united_balance_unlimited: true,
    balance_container: { links: [] },
  });
  const t3 = membershipType(33, `Раздельный ${tag}`, {
    is_united_balance: false,
    balance_container: {
      links: [
        { count: 4, service: { id: ids.svcPilates, title: 'P' } },
        { count: 4, service: { id: ids.svcBarre, title: 'B' } },
      ],
    },
  });
  l.types = [t1, t2, t3];
  state.m1 = 4001;
  for (const m of [
    membership(4001, state.c1Phone, t1), // created: 8 total, 5 left
    membership(4002, state.c2Phone, t2), // created: unlimited
    membership(4003, state.c2Phone, t1, { expiration_date: '2026-12-01 23:59:59' }), // expired
    membership(4004, state.c1Phone, t3), // split balance: problem
    membership(4005, state.c2Phone, t1, {
      activated_date: null,
      expiration_date: null,
      united_balance_services_count: 8,
    }), // not activated
    membership(4006, state.c1Phone, t1, { united_balance_services_count: 0 }), // used up
  ])
    mock.memberships.set(m.id, m);

  l.events = [
    {
      id: 7001,
      service_id: ids.svcPilates,
      staff_id: ids.staffAra,
      date: '2026-12-15 10:00:00',
      length: 3300,
      capacity: 12,
    }, // linked
    {
      id: 7002,
      service_id: ids.svcBarre,
      staff_id: ids.staffDana,
      date: '2026-12-16 19:00:00',
      length: 3300,
      capacity: 10,
    }, // created
    {
      id: 7003,
      service_id: ids.svcPilates,
      staff_id: ids.staffAra,
      date: '2026-12-14 07:00:00',
      length: 3300,
      capacity: 10,
    }, // past
    {
      id: 7004,
      service_id: 99,
      staff_id: ids.staffAra,
      date: '2026-12-17 09:00:00',
      length: 3300,
      capacity: 10,
    }, // unknown service
  ];
  l.appointments = [
    {
      id: 8001,
      activity_id: 7001,
      client: { id: 501 },
      attendance: 2,
      date: '2026-12-15 10:00:00',
    }, // booking with M1
    {
      id: 8002,
      activity_id: 7002,
      client: { id: 502 },
      attendance: 0,
      date: '2026-12-16 19:00:00',
    }, // booking with M2
    {
      id: 8003,
      activity_id: 7001,
      client: { id: 999 },
      attendance: 0,
      date: '2026-12-15 10:00:00',
    }, // unknown client
    {
      id: 8004,
      activity_id: 7001,
      client: { id: 502 },
      attendance: 0,
      deleted: true,
      date: '2026-12-15 10:00:00',
    }, // deleted
  ];
}

async function counts() {
  const p = t.prisma;
  return {
    users: await p.user.count(),
    trainers: await p.trainer.count(),
    classTypes: await p.classType.count(),
    types: await p.membershipType.count(),
    memberships: await p.membership.count(),
    ledger: await p.membershipLedger.count(),
    sessions: await p.classSession.count(),
    bookings: await p.booking.count(),
  };
}

const importer = () => t.get(AltegioImportService);
const syncer = () => t.get(AltegioSyncService);
const reconciler = () => t.get(AltegioReconcileService);

async function runImport(dryRun: boolean, dryRunId?: string) {
  const run = await importer().start({ dryRun, actorId: null, dryRunId });
  const report = await importer().execute(run.id);
  return { run, report };
}

async function setMode(mode: 'off' | 'import' | 'mirror') {
  await setSettings(t, { altegio_mode: mode });
}

beforeAll(async () => {
  mock = await new AltegioMock().start();
  Object.assign(process.env, {
    ALTEGIO_BASE_URL: mock.url,
    ALTEGIO_PARTNER_TOKEN: MOCK_TOKENS.partner,
    ALTEGIO_USER_TOKEN: MOCK_TOKENS.user,
    ALTEGIO_API_KEY: MOCK_TOKENS.apiKey,
    ALTEGIO_CHAIN_ID: MOCK_CHAIN,
  });
  t = await bootApp((b) =>
    b
      .overrideProvider(ALTEGIO_OPTIONS)
      .useValue({ limits: { perSecond: 10_000, perMinute: 100_000 }, retries: 2, retryBaseMs: 5 }),
  );
  restoreSettings = await setSettings(t, { altegio_mode: 'off', altegio_import_weeks: 4 });
  w = await makeWorld(t);
  await t.prisma.branch.update({ where: { id: w.branch.id }, data: { altegioId: LOC } });
  // the trainer known as «Арайлым» in Altegio
  await t.prisma.user.update({
    where: {
      id: (await t.prisma.trainer.findUniqueOrThrow({ where: { id: w.trainer.id } })).userId,
    },
    data: { firstName: `Арайлым${tag}`, lastName: 'Сапарова' },
  });
  const pilates = await t.prisma.classType.create({
    data: { nameRu: `Пилатес ${tag}`, nameKk: `Пилатес ${tag}` },
  });
  state.pilatesId = pilates.id;
  // already in the app: Altegio must not overwrite her name
  const c1 = await makeUser(t.prisma, ['client'], { firstName: 'Аня', lastName: null });
  state.c1Phone = c1.phone!;
  state.c1UserId = c1.id;
  state.c2Phone = `+7701${String(randomInt(1_000_000, 9_999_999))}`;
  // our class generated from a template at the time of event 7001 (10:00 Almaty)
  const s = await t.prisma.classSession.create({
    data: {
      branchId: w.branch.id,
      classTypeId: pilates.id,
      trainerId: w.trainer.id,
      roomId: w.room.id,
      startsAt: new Date('2026-12-15T05:00:00Z'),
      endsAt: new Date('2026-12-15T05:55:00Z'),
      capacity: 12,
    },
  });
  state.e1SessionId = s.id;
  await seedAltegio();
  for (const role of ['trainer', 'admin', 'owner'] as Role[]) {
    auth[role] = await tokenFor(t, await makeUser(t.prisma, ['client', role]));
  }
});

afterAll(async () => {
  await restoreSettings?.();
  // other test files share the database: no Altegio location left behind
  await t?.prisma.branch.updateMany({ where: { altegioId: LOC }, data: { altegioId: null } });
  await t?.close();
  await mock?.stop();
  for (const k of ENV_KEYS) delete process.env[k];
});

describe('import', () => {
  let dry: { run: { id: string }; report: AltegioImportReport };

  it('dry run reports everything and writes nothing', async () => {
    const before = await counts();
    dry = await runImport(true);
    expect(await counts()).toEqual(before);
    const c = dry.report.counts;
    expect(c.classTypes).toMatchObject({ total: 2, linked: 1, created: 1 });
    expect(c.trainers).toMatchObject({ total: 3, linked: 1, created: 1, skipped: 1 });
    expect(c.clients).toMatchObject({ linked: 1, created: 1, skipped: 3 });
    expect(c.membershipTypes).toMatchObject({ created: 2, skipped: 1 });
    // M1, M2, M5 created; M3 expired, M6 used up and M4 split skipped
    expect(c.memberships).toMatchObject({ total: 6, created: 3, skipped: 3 });
    expect(c.sessions).toMatchObject({ linked: 1, created: 1, skipped: 2 });
    expect(c.bookings).toMatchObject({ created: 2, skipped: 1 });
    const codes = dry.report.problems.map((p) => `${p.entity}:${p.code}`);
    expect(codes).toEqual(
      expect.arrayContaining([
        'clients:no_phone',
        'clients:bad_phone',
        'clients:duplicate_phone',
        'membershipTypes:split_balance',
        'memberships:split_balance',
        'sessions:unknown_service',
        'bookings:unknown_client',
        'trainers:created_check_details',
      ]),
    );
    // never a phone in the report
    expect(JSON.stringify(dry.report)).not.toMatch(/\d{10}/);
    const run = await t.prisma.altegioRun.findUniqueOrThrow({ where: { id: dry.run.id } });
    expect(run).toMatchObject({ status: 'done', dryRun: true });
  });

  it('is applied only in the import mode, after a dry run', async () => {
    await expect(
      importer().start({ dryRun: false, actorId: null, dryRunId: dry.run.id }),
    ).rejects.toMatchObject({
      code: 'ALTEGIO_WRONG_MODE',
    });
    await setMode('import');
    await expect(importer().start({ dryRun: false, actorId: null })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
  });

  it('applies what the dry run said', async () => {
    const { report } = await runImport(false, dry.run.id);
    expect(report.counts).toEqual(dry.report.counts);
    expect(report.changedSinceDryRun).toBe(false);

    const c1 = await t.prisma.user.findUniqueOrThrow({ where: { id: state.c1UserId } });
    expect(c1).toMatchObject({ altegioId: '501', firstName: 'Аня', lastName: 'Ким' });
    expect(c1.birthDate?.toISOString().slice(0, 10)).toBe('1995-04-03');
    const c2 = await t.prisma.user.findUniqueOrThrow({ where: { phone: state.c2Phone } });
    expect(c2).toMatchObject({ altegioId: '502', firstName: 'Мадина', lastName: 'Сапарова' });

    const trainer = await t.prisma.trainer.findUniqueOrThrow({
      where: { altegioId: String(ids.staffDana) },
      include: { user: true },
    });
    expect(trainer.user).toMatchObject({ phone: null, firstName: `Дана${tag}`, lastName: 'Ким' });

    const m1 = await t.prisma.membership.findUniqueOrThrow({
      where: { altegioId: '4001' },
      include: {
        ledger: { orderBy: { createdAt: 'asc' } },
        type: { include: { classTypes: true } },
      },
    });
    expect(m1).toMatchObject({ visitsTotal: 8, visitsLeft: 5, reserved: 1, status: 'active' });
    expect(m1.expiresAt?.toISOString()).toBe('2026-12-31T19:00:00.000Z'); // Jan 1, 00:00 Almaty
    expect(m1.ledger.map((l) => [l.op, l.deltaVisits, l.deltaReserved])).toEqual([
      ['purchase', 8, 0],
      ['manual_adjust', -3, 0],
      ['reserve', 0, 1],
    ]);
    expect(m1.type).toMatchObject({ isOnlineSale: false, visitsCount: 8, validityDays: 30 });
    expect(m1.type.classTypes.map((c) => c.classTypeId)).toEqual([state.pilatesId]);

    const m2 = await t.prisma.membership.findUniqueOrThrow({ where: { altegioId: '4002' } });
    expect(m2).toMatchObject({
      visitsTotal: null,
      visitsLeft: null,
      status: 'active',
      reserved: 1,
    });
    const m5 = await t.prisma.membership.findUniqueOrThrow({ where: { altegioId: '4005' } });
    expect(m5).toMatchObject({ status: 'pending_activation', startsAt: null, visitsLeft: 8 });

    const e1 = await t.prisma.classSession.findUniqueOrThrow({ where: { id: state.e1SessionId } });
    expect(e1.altegioId).toBe('7001');
    const e2 = await t.prisma.classSession.findUniqueOrThrow({ where: { altegioId: '7002' } });
    expect(e2).toMatchObject({ capacity: 10, roomId: w.room.id });
    expect(e2.endsAt.getTime() - e2.startsAt.getTime()).toBe(55 * MIN);

    const b1 = await t.prisma.booking.findUniqueOrThrow({ where: { altegioId: '8001' } });
    expect(b1).toMatchObject({
      sessionId: state.e1SessionId,
      source: 'altegio',
      status: 'booked',
      membershipId: m1.id,
    });
    expect(await t.prisma.booking.findUnique({ where: { altegioId: '8002' } })).not.toBeNull();

    await expectBalancesMatchLedger(t.prisma);
    expect(t.push.sent.length).toBe(0); // nobody is notified by an import
    expect(await t.prisma.auditLog.count({ where: { entity: 'altegio', action: 'import' } })).toBe(
      1,
    );
  });

  it('a second import creates nothing', async () => {
    const before = await counts();
    const again = await runImport(true);
    const applied = await runImport(false, again.run.id);
    for (const c of Object.values(applied.report.counts)) expect(c.created).toBe(0);
    expect(applied.report.counts.memberships.unchanged).toBe(3);
    expect(await counts()).toEqual(before);
  });

  it('reconciliation right after the import is 100%', async () => {
    const run = await reconciler().start(null);
    const report = await reconciler().execute(run.id);
    expect(report).toMatchObject({ total: 3, matched: 3, matchedPercent: 100, mismatches: [] });
  });
});

describe('mirror', () => {
  beforeAll(async () => {
    await setMode('mirror');
    mock.reset();
  });

  it('a class created here becomes an Altegio event', async () => {
    const s = await t.prisma.classSession.create({
      data: {
        branchId: w.branch.id,
        classTypeId: state.pilatesId,
        trainerId: w.trainer.id,
        roomId: w.room2.id,
        startsAt: new Date('2026-12-17T05:00:00Z'),
        endsAt: new Date('2026-12-17T05:55:00Z'),
        capacity: 8,
      },
    });
    const task = await t.prisma.altegioSyncTask.findFirstOrThrow({ where: { entityId: s.id } });
    expect(task).toMatchObject({ entity: 'session', status: 'pending' });
    await syncer().processDue();
    const linked = await t.prisma.classSession.findUniqueOrThrow({ where: { id: s.id } });
    expect(linked.altegioId).not.toBeNull();
    const event = mock.location(LOC).events.find((e) => String(e.id) === linked.altegioId)!;
    expect(event).toMatchObject({
      date: '2026-12-17 10:00:00',
      service_id: ids.svcPilates,
      staff_id: ids.staffAra,
      capacity: 8,
      length: 3300,
    });
    state.e1SessionId = s.id; // the class used below
  });

  it('booking, late cancel and balance reach Altegio', async () => {
    const booking = await t.get(BookingsService).book({
      userId: state.c1UserId,
      sessionId: state.e1SessionId,
      source: 'app',
      actorId: state.c1UserId,
    });
    expect(await syncer().processDue()).toBe(1);
    const linked = await t.prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    const appt = mock.location(LOC).appointments.find((a) => String(a.id) === linked.altegioId)!;
    expect(appt).toMatchObject({ client: { id: 501 }, attendance: 2, api_id: booking.id });

    await t
      .get(BookingsService)
      .cancel(booking.id, { id: state.c1UserId, staff: true }, { asLate: true });
    const m1 = await t.prisma.membership.findUniqueOrThrow({ where: { altegioId: '4001' } });
    expect(m1.visitsLeft).toBe(4);
    const tasks = await t.prisma.altegioSyncTask.findMany({ where: { status: 'pending' } });
    expect(tasks.map((x) => x.entity).sort()).toEqual(['booking', 'membership']);
    await syncer().processDue();
    expect(appt.deleted).toBe(true);
    expect(mock.memberships.get(4001)!.united_balance_services_count).toBe(4);
    expect(mock.callsTo('POST', /set_balance$/).at(-1)!.body).toEqual({
      united_balance_services_count: 4,
    });
  });

  it('Altegio down never blocks a booking; the task is retried later', async () => {
    const s = await w.session(2 * 24 * HOUR, { classTypeId: state.pilatesId });
    // make the class mirrorable: its trainer is linked in Altegio
    await t.prisma.classSession.update({ where: { id: s.id }, data: { trainerId: w.trainer.id } });
    await syncer().processDue(); // the event is created
    mock.down = true;
    const booking = await t.get(BookingsService).book({
      userId: state.c1UserId,
      sessionId: s.id,
      source: 'app',
      actorId: state.c1UserId,
    });
    expect(booking.status).toBe('booked');
    await syncer().processDue();
    const task = await t.prisma.altegioSyncTask.findFirstOrThrow({
      where: { entityId: booking.id },
    });
    expect(task).toMatchObject({
      status: 'pending',
      attempts: 1,
      lastError: 'HTTP_503 (HTTP 503)',
    });
    expect(task.nextAttemptAt!.getTime()).toBe(t.clock.now().getTime() + 5_000);
    // nothing is due yet
    expect(await syncer().processDue()).toBe(0);
    mock.down = false;
    expect(await syncer().processDue(new Date(t.clock.now().getTime() + 6_000))).toBe(1);
    const done = await t.prisma.altegioSyncTask.findUniqueOrThrow({ where: { id: task.id } });
    expect(done).toMatchObject({ status: 'sent', result: 'appointment_created', attempts: 2 });
  });

  it('429 waits for Retry-After without spending an attempt', async () => {
    await t.prisma.membership.update({ where: { altegioId: '4005' }, data: { visitsLeft: 7 } });
    mock.failNext(429, 1, { retryAfter: 7, match: /loyalty/ });
    await syncer().processDue();
    const task = await t.prisma.altegioSyncTask.findFirstOrThrow({
      where: { entity: 'membership', status: 'pending' },
    });
    expect(task.attempts).toBe(0);
    expect(task.nextAttemptAt!.getTime()).toBe(t.clock.now().getTime() + 7_000);
    await syncer().processDue(new Date(t.clock.now().getTime() + 8_000));
    expect(mock.memberships.get(4005)!.united_balance_services_count).toBe(7);
    // put the cache back as the ledger says
    await t.prisma.membership.update({ where: { altegioId: '4005' }, data: { visitsLeft: 8 } });
    await syncer().processDue();
  });

  it('a 4xx fails at once; «Повторить» puts it back', async () => {
    const m2 = await t.prisma.membership.findUniqueOrThrow({ where: { altegioId: '4001' } });
    mock.memberships.delete(4001);
    await t.prisma.membership.update({ where: { id: m2.id }, data: { visitsLeft: 3 } });
    await syncer().processDue();
    const failed = await t.prisma.altegioSyncTask.findFirstOrThrow({
      where: { entityId: m2.id, status: 'failed' },
    });
    expect(failed.lastError).toBe('MEMBERSHIP_NOT_FOUND (HTTP 404)');

    const res = await http()
      .post('/admin/integrations/altegio/tasks/retry')
      .set('Authorization', `Bearer ${auth.admin}`)
      .send({ ids: [failed.id] })
      .expect(200);
    expect(res.body).toEqual({ retried: 1 });
    mock.memberships.set(
      4001,
      membership(4001, state.c1Phone, mock.location(LOC).types[0]!, {
        united_balance_services_count: 4,
      }),
    );
    await t.prisma.membership.update({ where: { id: m2.id }, data: { visitsLeft: 4 } });
    await syncer().processDue();
    // the retried task carried the later change too: one task, one request
    expect(
      await t.prisma.altegioSyncTask.findUniqueOrThrow({ where: { id: failed.id } }),
    ).toMatchObject({
      status: 'sent',
      result: 'no_changes',
    });
    expect(
      await t.prisma.altegioSyncTask.count({ where: { entityId: m2.id, status: 'pending' } }),
    ).toBe(0);
  });

  it('after the last attempt a task is failed', async () => {
    const restore = await setSettings(t, { altegio_mode: 'mirror', altegio_sync_max_attempts: 2 });
    mock.down = true;
    await t.prisma.membership.update({ where: { altegioId: '4005' }, data: { visitsLeft: 6 } });
    const now = t.clock.now().getTime();
    await syncer().processDue(new Date(now));
    await syncer().processDue(new Date(now + HOUR));
    const task = await t.prisma.altegioSyncTask.findFirstOrThrow({
      where: { entity: 'membership', lastError: { startsWith: 'HTTP_503' } },
      orderBy: { updatedAt: 'desc' },
    });
    expect(task).toMatchObject({ status: 'failed', attempts: 2 });
    mock.down = false;
    await t.prisma.membership.update({ where: { altegioId: '4005' }, data: { visitsLeft: 8 } });
    await restore();
    await setMode('mirror');
    await syncer().processDue();
  });

  it('with the mode off nothing is queued and waiting tasks are dropped', async () => {
    await t.prisma.membership.update({ where: { altegioId: '4005' }, data: { visitsLeft: 7 } });
    await setMode('off');
    await t.prisma.membership.update({ where: { altegioId: '4005' }, data: { visitsLeft: 8 } });
    expect(await t.prisma.altegioSyncTask.count({ where: { status: 'pending' } })).toBe(1);
    await syncer().processDue();
    expect(await t.prisma.altegioSyncTask.count({ where: { status: 'pending' } })).toBe(0);
    expect(
      await t.prisma.altegioSyncTask.count({ where: { status: 'skipped', result: 'mode_off' } }),
    ).toBeGreaterThan(0);
    await setMode('mirror');
  });

  it('a membership freeze is mirrored', async () => {
    const m = await t.prisma.membership.findUniqueOrThrow({ where: { altegioId: '4001' } });
    // a freeze needs the classes in its period cancelled first
    for (const b of await t.prisma.booking.findMany({
      where: { membershipId: m.id, status: 'booked' },
    })) {
      await t.get(BookingsService).cancel(b.id, { id: state.c1UserId, staff: true });
    }
    await t.get(MembershipsService).freeze(state.c1UserId, m.id, 7);
    await syncer().processDue();
    const theirs = mock.memberships.get(4001)!;
    expect(theirs.is_frozen).toBe(true);
    const after = await t.prisma.membership.findUniqueOrThrow({ where: { id: m.id } });
    const reconcile = await reconciler().execute((await reconciler().start(null)).id);
    expect(reconcile.mismatches.filter((x) => x.membershipId === after.id)).toEqual([]);
  });
});

describe('reconciliation', () => {
  it('lists differences and «Отправить наше значение» fixes them', async () => {
    mock.memberships.get(4005)!.united_balance_services_count = 2;
    // sold in the app after the move, and in Altegio after the move
    const types = await t.prisma.membershipType.findFirstOrThrow({ where: { altegioId: '31' } });
    const here = await t.prisma.$transaction((tx) =>
      t.get(MembershipsService).issue(tx, { userId: state.c1UserId, typeId: types.id }),
    );
    const there = membership(4100, '+77000000000', mock.location(LOC).types[0]!, {
      created_date: '2026-12-14 09:00:00',
      expiration_date: '2099-01-01 00:00:00',
    });
    mock.memberships.set(4100, there);

    const report = await reconciler().execute((await reconciler().start(null)).id);
    expect(report.matchedPercent).toBeLessThan(100);
    const m5 = await t.prisma.membership.findUniqueOrThrow({ where: { altegioId: '4005' } });
    expect(report.mismatches).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'balance', membershipId: m5.id, ours: '8', theirs: '2' }),
        expect.objectContaining({ field: 'only_elastica', membershipId: here.id }),
        expect.objectContaining({ field: 'only_altegio', altegioId: '4100' }),
      ]),
    );

    const res = await http()
      .post('/admin/integrations/altegio/reconcile/push')
      .set('Authorization', `Bearer ${auth.admin}`)
      .send({ membershipId: m5.id })
      .expect(200);
    expect(res.body.result).toBe('balance=8');
    const again = await reconciler().execute((await reconciler().start(null)).id);
    expect(again.mismatches.find((x) => x.field === 'balance')).toBeUndefined();
    mock.memberships.delete(4100);
  });

  it('runs once a night after the set time', async () => {
    const restore = await setSettings(t, {
      altegio_mode: 'mirror',
      altegio_reconcile_time: '03:00',
    });
    const day = '2027-01-05';
    expect(
      await reconciler().nightly(new Date(`${day}T21:30:00+05:00`.replace(day, '2027-01-04'))),
    ).toBe(1);
    expect(await reconciler().nightly(new Date(`${day}T02:59:00+05:00`))).toBe(0);
    t.clock.set(`${day}T03:10:00+05:00`);
    expect(await reconciler().nightly(new Date(`${day}T03:10:00+05:00`))).toBe(1);
    expect(await reconciler().nightly(new Date(`${day}T04:00:00+05:00`))).toBe(0);
    t.clock.set('2026-12-14T03:00:00Z');
    await restore();
    await setMode('mirror');
  });
});

describe('admin API', () => {
  it('admin sees the state, only the owner changes the mode or imports', async () => {
    const status = await http()
      .get('/admin/integrations/altegio')
      .set('Authorization', `Bearer ${auth.admin}`)
      .expect(200);
    expect(status.body).toMatchObject({
      mode: 'mirror',
      configured: true,
      credentials: { partnerToken: true, userToken: true, apiKey: true, chainId: true },
    });
    expect(status.body.branches).toEqual(
      expect.arrayContaining([{ id: w.branch.id, name: w.branch.name, locationId: LOC }]),
    );
    expect(JSON.stringify(status.body)).not.toContain(MOCK_TOKENS.partner);
    await http()
      .get('/admin/integrations/altegio')
      .set('Authorization', `Bearer ${auth.trainer}`)
      .expect(403);
    await http()
      .put('/admin/integrations/altegio/mode')
      .set('Authorization', `Bearer ${auth.admin}`)
      .send({ mode: 'off' })
      .expect(403);
    await http()
      .post('/admin/integrations/altegio/import/dry-run')
      .set('Authorization', `Bearer ${auth.admin}`)
      .expect(403);
    const mode = await http()
      .put('/admin/integrations/altegio/mode')
      .set('Authorization', `Bearer ${auth.owner}`)
      .send({ mode: 'import' })
      .expect(200);
    expect(mode.body.mode).toBe('import');
  });

  it('a dry run started from the admin finishes in the background', async () => {
    const res = await http()
      .post('/admin/integrations/altegio/import/dry-run')
      .set('Authorization', `Bearer ${auth.owner}`)
      .expect(202);
    expect(res.body).toMatchObject({ kind: 'import', dryRun: true });
    await http()
      .post('/admin/integrations/altegio/reconcile')
      .set('Authorization', `Bearer ${auth.admin}`)
      .expect((r) => expect([202, 409]).toContain(r.status));
    let run = res.body;
    for (let i = 0; i < 100 && run.status === 'running'; i++) {
      await new Promise((r) => setTimeout(r, 50));
      run = (
        await http()
          .get(`/admin/integrations/altegio/runs/${res.body.id}`)
          .set('Authorization', `Bearer ${auth.admin}`)
          .expect(200)
      ).body;
    }
    expect(run.status).toBe('done');
    expect(run.import.counts.memberships.unchanged).toBe(3);
    const list = await http()
      .get('/admin/integrations/altegio/runs?kind=import&limit=2')
      .set('Authorization', `Bearer ${auth.admin}`)
      .expect(200);
    expect(list.body[0].id).toBe(res.body.id);
  });

  it('checks the connection and lists the queue', async () => {
    const check = await http()
      .post('/admin/integrations/altegio/check')
      .set('Authorization', `Bearer ${auth.admin}`)
      .expect(200);
    expect(check.body.checks).toEqual(
      expect.arrayContaining([
        { name: 'credentials', ok: true, error: null },
        { name: `location:${w.branch.name}`, ok: true, error: null },
      ]),
    );
    const tasks = await http()
      .get('/admin/integrations/altegio/tasks?status=sent&pageSize=5')
      .set('Authorization', `Bearer ${auth.admin}`)
      .expect(200);
    expect(tasks.body.total).toBeGreaterThan(0);
    expect(tasks.body.items[0]).toMatchObject({ status: 'sent' });
  });

  it('the location id of a branch is set in the directory, once per location', async () => {
    const other = await t.prisma.branch.create({
      data: { name: `Other ${tag}`, qrSecretEnc: w.branch.qrSecretEnc },
    });
    const res = await http()
      .patch(`/admin/branches/${other.id}`)
      .set('Authorization', `Bearer ${auth.owner}`)
      .send({ altegioLocationId: LOC })
      .expect(409);
    expect(res.body.code).toBe('IN_USE');
    const ok = await http()
      .patch(`/admin/branches/${other.id}`)
      .set('Authorization', `Bearer ${auth.owner}`)
      .send({ altegioLocationId: '123' })
      .expect(200);
    expect(ok.body.altegioLocationId).toBe('123');
    await t.prisma.branch.update({
      where: { id: other.id },
      data: { altegioId: null, isActive: false },
    });
  });
});

describe('client and logs', () => {
  it('no personal data in the request log, the runs or the tasks', async () => {
    const log = await t.prisma.altegioApiLog.findMany({
      select: { method: true, path: true, status: true, errorCode: true },
    });
    expect(log.length).toBeGreaterThan(10);
    const text = JSON.stringify(log);
    expect(text).not.toMatch(/\?|phone|\d{10}|Анна|Ким/);
    expect(log.some((l) => l.status === 503 && l.errorCode === 'HTTP_503')).toBe(true);
    const runs = JSON.stringify(await t.prisma.altegioRun.findMany({ select: { error: true } }));
    const tasks = JSON.stringify(
      await t.prisma.altegioSyncTask.findMany({ select: { lastError: true, result: true } }),
    );
    expect(runs + tasks).not.toMatch(/\d{10}|Анна|Injected/);
  });

  it('retries 5xx, gives up on 4xx, and reports missing secrets', async () => {
    const redis = new Redis(inject('redisUrl'));
    const limiter = new AltegioRateLimiter(
      redis,
      { perSecond: 1000, perMinute: 100_000 },
      `rl-test-${tag}`,
    );
    const api = new AltegioApi(
      {
        baseUrl: mock.url,
        partnerToken: MOCK_TOKENS.partner,
        userToken: MOCK_TOKENS.user,
        apiKey: MOCK_TOKENS.apiKey,
        chainId: MOCK_CHAIN,
      },
      limiter,
      () => undefined,
      { retries: 2, retryBaseMs: 5 },
    );
    mock.failNext(502, 2);
    expect((await api.eventServices(LOC)).length).toBe(2);
    expect(api.requests).toBe(3);
    const bad = new AltegioApi(
      { baseUrl: mock.url, partnerToken: 'x', userToken: 'y' },
      limiter,
      () => undefined,
    );
    const err = await bad.eventServices(LOC).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AltegioError);
    expect(err).toMatchObject({ status: 401, retryable: false });
    expect(AltegioApi.missing({ baseUrl: 'x', partnerToken: 'p' })).toEqual([
      'ALTEGIO_USER_TOKEN',
      'ALTEGIO_API_KEY',
      'ALTEGIO_CHAIN_ID',
    ]);
    const dead = new AltegioApi(
      { baseUrl: 'http://127.0.0.1:1', partnerToken: 'p', userToken: 'u' },
      limiter,
      () => undefined,
      { retries: 0 },
    );
    expect(await dead.eventServices(LOC).catch((e: unknown) => e)).toMatchObject({
      status: 0,
      code: 'NETWORK',
    });
    await redis.quit();
  });

  it('never more than 5 requests a second', async () => {
    const redis = new Redis(inject('redisUrl'));
    const limiter = new AltegioRateLimiter(
      redis,
      { perSecond: 5, perMinute: 200 },
      `rl-${tag}-${Date.now()}`,
    );
    const times: number[] = [];
    await Promise.all(
      Array.from({ length: 12 }, async () => {
        await limiter.acquire();
        times.push(Date.now());
      }),
    );
    const perSecond = new Map<number, number>();
    for (const x of times)
      perSecond.set(Math.floor(x / 1000), (perSecond.get(Math.floor(x / 1000)) ?? 0) + 1);
    expect(Math.max(...perSecond.values())).toBeLessThanOrEqual(5);
    expect(perSecond.size).toBeGreaterThanOrEqual(3);
    await redis.quit();
  });
});
