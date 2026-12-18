import request from 'supertest';
import type { Role } from '@elastica/shared';
import { addDays, isoWeekday, zonedDate, zonedTimeToUtc } from '@elastica/shared';
import { BookingsService } from '../src/modules/bookings/bookings.service.js';
import { ScheduleService } from '../src/modules/schedule/schedule.service.js';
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
  nextPhone,
  tokenFor,
} from './fixtures.js';

let t: TestApp;
let w: World;
const auth: Partial<Record<Role, string>> = {};
const ids: Partial<Record<Role, string>> = {};

const http = () => request(t.app.getHttpServer());
const as = (role: Role) => `Bearer ${auth[role]}`;

beforeAll(async () => {
  t = await bootApp();
  w = await makeWorld(t);
  for (const role of ['client', 'trainer', 'admin', 'owner'] as Role[]) {
    const u = await makeUser(t.prisma, role === 'client' ? ['client'] : ['client', role]);
    ids[role] = u.id;
    auth[role] = await tokenFor(t, u);
  }
});

afterAll(async () => {
  await t?.close();
});

describe('roles on staff routes (checked on the server)', () => {
  const week = () => ({
    from: t.clock.now().toISOString(),
    to: new Date(t.clock.now().getTime() + 7 * DAY).toISOString(),
  });

  // [method, path, lowest role allowed]
  const routes: Array<[string, () => string, Role]> = [
    ['get', () => `/admin/sessions?from=${week().from}&to=${week().to}`, 'trainer'],
    ['get', () => '/admin/branches', 'trainer'],
    ['get', () => '/admin/clients', 'admin'],
    ['get', () => '/admin/membership-types', 'admin'],
    ['get', () => '/admin/class-types', 'admin'],
    ['get', () => '/admin/goals', 'admin'],
    ['get', () => '/admin/trainers', 'admin'],
    ['get', () => '/admin/rooms', 'admin'],
    ['get', () => '/admin/banners', 'admin'],
    ['get', () => '/admin/legal', 'admin'],
    ['get', () => '/admin/audit', 'admin'],
    ['get', () => '/admin/staff', 'owner'],
  ];
  const order: Role[] = ['client', 'trainer', 'admin', 'owner'];

  it.each(routes)('%s %s', async (method, path, lowest) => {
    for (const role of order) {
      const allowed = order.indexOf(role) >= order.indexOf(lowest);
      const res = await (http() as unknown as Record<string, (p: string) => request.Test>)[method]!(
        path(),
      ).set('Authorization', as(role));
      expect([role, res.status]).toEqual([role, allowed ? 200 : 403]);
    }
    await http().get(path()).expect(401);
  });

  it('owner-only writes are refused to an admin', async () => {
    await http()
      .post('/admin/membership-types')
      .set('Authorization', as('admin'))
      .send({})
      .expect(403);
    await http()
      .put(`/admin/staff/${ids.client}/roles`)
      .set('Authorization', as('admin'))
      .send({ roles: ['admin'] })
      .expect(403);
    await http().post('/admin/legal').set('Authorization', as('admin')).send({}).expect(403);
  });
});

describe('week grid and trainer cabinet', () => {
  it('admin sees cancelled sessions too; a trainer only her own', async () => {
    const s1 = await w.session(2 * DAY);
    const s2 = await w.session(2 * DAY + HOUR, { status: 'cancelled' });
    const range = {
      from: new Date(s1.startsAt.getTime() - HOUR).toISOString(),
      to: new Date(s2.startsAt.getTime() + HOUR).toISOString(),
      branchId: w.branch.id,
    };
    const all = await http()
      .get('/admin/sessions')
      .query(range)
      .set('Authorization', as('admin'))
      .expect(200);
    expect(all.body.map((s: { id: string }) => s.id)).toEqual(
      expect.arrayContaining([s1.id, s2.id]),
    );
    expect(all.body.find((s: { id: string }) => s.id === s2.id).status).toBe('cancelled');

    const trainer = await t.prisma.trainer.findUniqueOrThrow({ where: { id: s1.trainerId } });
    const trainerUser = await t.prisma.user.findUniqueOrThrow({ where: { id: trainer.userId } });
    const mine = await http()
      .get('/admin/sessions')
      .query({ ...range, trainerId: s2.trainerId })
      .set('Authorization', `Bearer ${await tokenFor(t, trainerUser)}`)
      .expect(200);
    expect(mine.body.map((s: { id: string }) => s.id)).toEqual([s1.id]);

    // a trainer without a trainer profile sees nothing
    const none = await http()
      .get('/admin/sessions')
      .query(range)
      .set('Authorization', as('trainer'))
      .expect(200);
    expect(none.body).toEqual([]);
  });

  it('rejects a period over 62 days', async () => {
    await http()
      .get('/admin/sessions')
      .query({
        from: t.clock.now().toISOString(),
        to: new Date(t.clock.now().getTime() + 70 * DAY).toISOString(),
      })
      .set('Authorization', as('admin'))
      .expect(400);
  });
});

describe('templates: preview and generation', () => {
  it('preview lists dates and the busy ones; creation skips the busy slots', async () => {
    const tz = 'Asia/Almaty';
    const today = zonedDate(t.clock.now(), tz);
    // a busy slot for the room: Thursday 19:00 next week
    const thursday = addDays(today, ((4 - isoWeekday(today) + 7) % 7) + 7);
    const busyStart = zonedTimeToUtc(thursday, '19:00', tz);
    await t.prisma.classSession.create({
      data: {
        branchId: w.branch.id,
        classTypeId: w.stretch.id,
        trainerId: w.trainer2.id,
        roomId: w.room2.id,
        startsAt: busyStart,
        endsAt: new Date(busyStart.getTime() + HOUR),
        capacity: 6,
      },
    });
    const body = {
      classTypeId: w.pilates.id,
      trainerId: w.trainer.id,
      roomId: w.room2.id,
      weekdays: [2, 4],
      startTime: '19:00',
      durationMin: 55,
      validFrom: today,
      validTo: addDays(today, 14),
    };
    const preview = await http()
      .post('/admin/schedule-templates/preview')
      .set('Authorization', as('admin'))
      .send(body)
      .expect(200);
    expect(preview.body.conflicts).toContainEqual({ date: thursday, reason: 'room_busy' });
    expect(preview.body.dates.length).toBeGreaterThanOrEqual(2);
    expect(preview.body.dates).not.toContain(thursday);

    // the trainer is busy elsewhere at the same time
    const tuesday = preview.body.dates[0] as string;
    const tStart = zonedTimeToUtc(tuesday, '19:00', tz);
    const other = await t.prisma.room.create({
      data: { branchId: w.branch.id, name: 'Другой', defaultCapacity: 5 },
    });
    await t.prisma.classSession.create({
      data: {
        branchId: w.branch.id,
        classTypeId: w.stretch.id,
        trainerId: w.trainer.id,
        roomId: other.id,
        startsAt: tStart,
        endsAt: new Date(tStart.getTime() + HOUR),
        capacity: 5,
      },
    });
    const again = await http()
      .post('/admin/schedule-templates/preview')
      .set('Authorization', as('admin'))
      .send(body)
      .expect(200);
    expect(again.body.conflicts).toContainEqual({ date: tuesday, reason: 'trainer_busy' });

    await http()
      .post('/schedule-templates')
      .set('Authorization', as('admin'))
      .send(body)
      .expect(201);
    const created = await t.prisma.classSession.findMany({
      where: { roomId: w.room2.id, classTypeId: w.pilates.id, templateId: { not: null } },
    });
    expect(created.length).toBe(again.body.dates.length);
  });

  it('copies a week; copying again creates nothing new', async () => {
    const tz = 'Asia/Almaty';
    const branch = await t.prisma.branch.create({
      data: { name: 'Copy', qrSecretEnc: w.branch.qrSecretEnc },
    });
    const room = await t.prisma.room.create({
      data: { branchId: branch.id, name: 'Зал', defaultCapacity: 8 },
    });
    const today = zonedDate(t.clock.now(), tz);
    const monday = addDays(today, 8 - isoWeekday(today)); // next Monday
    for (const [d, time] of [
      [0, '10:00'],
      [2, '18:30'],
    ] as const) {
      const startsAt = zonedTimeToUtc(addDays(monday, d), time, tz);
      await t.prisma.classSession.create({
        data: {
          branchId: branch.id,
          classTypeId: w.stretch.id,
          trainerId: w.trainer2.id,
          roomId: room.id,
          startsAt,
          endsAt: new Date(startsAt.getTime() + 55 * 60_000),
          capacity: 8,
        },
      });
    }
    const body = { branchId: branch.id, fromWeek: monday, toWeek: addDays(monday, 7) };
    const first = await http()
      .post('/admin/schedule/copy-week')
      .set('Authorization', as('admin'))
      .send(body)
      .expect(200);
    expect(first.body).toEqual({ created: 2, skipped: 0 });
    const copy = await t.prisma.classSession.findFirstOrThrow({
      where: { branchId: branch.id, startsAt: zonedTimeToUtc(addDays(monday, 9), '18:30', tz) },
    });
    expect(copy.capacity).toBe(8);
    const second = await http()
      .post('/admin/schedule/copy-week')
      .set('Authorization', as('admin'))
      .send(body)
      .expect(200);
    expect(second.body).toEqual({ created: 0, skipped: 2 });
    await http()
      .post('/admin/schedule/copy-week')
      .set('Authorization', as('admin'))
      .send({ ...body, toWeek: addDays(monday, 8) })
      .expect(400);
    expect(await t.prisma.auditLog.count({ where: { action: 'copy_week' } })).toBe(2);
  });
});

describe('clients', () => {
  it('creates a card by phone, finds it in any phone format and by name', async () => {
    const phone = nextPhone();
    const created = await http()
      .post('/admin/clients')
      .set('Authorization', as('admin'))
      .send({ phone, firstName: 'Айгерім', lastName: 'Сәрсенова' })
      .expect(201);
    expect(created.body).toMatchObject({ phone, firstName: 'Айгерім', memberships: [] });
    const dup = await http()
      .post('/admin/clients')
      .set('Authorization', as('admin'))
      .send({ phone, firstName: 'X', lastName: 'Y' })
      .expect(409);
    expect(dup.body).toMatchObject({ code: 'PHONE_TAKEN', details: { userId: created.body.id } });

    const local = `8 ${phone.slice(2, 5)} ${phone.slice(5, 8)}-${phone.slice(8, 10)}-${phone.slice(10)}`;
    for (const q of [local, phone.slice(-7), 'сәрсен', 'айгерім сәрсенова']) {
      const r = await http()
        .get('/admin/clients')
        .query({ q })
        .set('Authorization', as('admin'))
        .expect(200);
      expect([q, r.body.items.map((i: { id: string }) => i.id)]).toEqual([
        q,
        expect.arrayContaining([created.body.id]),
      ]);
    }
    const page = await http()
      .get('/admin/clients')
      .query({ pageSize: 2 })
      .set('Authorization', as('admin'))
      .expect(200);
    expect(page.body.items).toHaveLength(2);
    expect(page.body.total).toBeGreaterThan(2);
  });

  it('edits, blocks (signs out) and keeps notes; everything audited', async () => {
    const c = await makeUser(t.prisma);
    await t.get((await import('../src/modules/auth/tokens.service.js')).TokensService).issue(c);
    const r = await http()
      .patch(`/admin/clients/${c.id}`)
      .set('Authorization', as('admin'))
      .send({ firstName: 'Новое', birthDate: '1995-03-08', isBlocked: true })
      .expect(200);
    expect(r.body).toMatchObject({ firstName: 'Новое', birthDate: '1995-03-08', isBlocked: true });
    expect(await t.prisma.refreshToken.count({ where: { userId: c.id, revokedAt: null } })).toBe(0);
    expect(await t.prisma.auditLog.count({ where: { entityId: c.id, action: 'block' } })).toBe(1);
    const other = await makeUser(t.prisma);
    await http()
      .patch(`/admin/clients/${c.id}`)
      .set('Authorization', as('admin'))
      .send({ phone: other.phone })
      .expect(409);

    const note = await http()
      .post(`/admin/clients/${c.id}/notes`)
      .set('Authorization', as('admin'))
      .send({ body: 'Травма колена, без прыжков' })
      .expect(201);
    const detail = await http()
      .get(`/admin/clients/${c.id}`)
      .set('Authorization', as('admin'))
      .expect(200);
    expect(detail.body.notes[0]).toMatchObject({ body: 'Травма колена, без прыжков' });
    await http()
      .delete(`/admin/notes/${note.body.id}`)
      .set('Authorization', as('admin'))
      .expect(204);
    await http()
      .delete(`/admin/notes/${note.body.id}`)
      .set('Authorization', as('admin'))
      .expect(404);
  });

  it('booking history and orders of a card', async () => {
    const c = await makeUser(t.prisma);
    await giveMembership(t, c.id, w.types.p8.id);
    const s = await w.session(DAY);
    await http()
      .post('/bookings')
      .set('Authorization', as('admin'))
      .send({ sessionId: s.id, userId: c.id })
      .expect(201);
    const hist = await http()
      .get(`/admin/clients/${c.id}/bookings`)
      .set('Authorization', as('admin'))
      .expect(200);
    expect(hist.body[0]).toMatchObject({
      status: 'booked',
      source: 'admin',
      session: { id: s.id },
    });
    const orders = await http()
      .get(`/admin/clients/${c.id}/orders`)
      .set('Authorization', as('admin'))
      .expect(200);
    expect(orders.body).toEqual([]);
  });

  it('staff may book a client beyond the app booking window', async () => {
    const c = await makeUser(t.prisma);
    await giveMembership(t, c.id, w.types.unlim.id);
    const far = await w.session(20 * DAY);
    await http()
      .post('/bookings')
      .set('Authorization', `Bearer ${await tokenFor(t, c)}`)
      .send({ sessionId: far.id })
      .expect(422);
    await http()
      .post('/bookings')
      .set('Authorization', as('admin'))
      .send({ sessionId: far.id, userId: c.id })
      .expect(201);
  });
});

describe('sale at the front desk (stage 4 criterion)', () => {
  it('creates a paid order and the membership in one go; a repeated tap does not sell twice', async () => {
    const c = await makeUser(t.prisma);
    const sell = () =>
      http()
        .post('/admin/sales')
        .set('Authorization', as('admin'))
        .set('Idempotency-Key', `sale-${c.id}`)
        .send({ userId: c.id, typeId: w.types.p8.id, method: 'cash' });
    const first = await sell().expect(201);
    expect(first.body.order).toMatchObject({
      status: 'paid',
      provider: 'cash',
      amountKzt: 30000,
      membershipTypeName: '8 занятий',
    });
    expect(first.body.order.number).toMatch(/^E-\d{6}$/);
    expect(first.body.membership).toMatchObject({ visitsLeft: 8, status: 'active' });

    const second = await sell().expect(201);
    expect(second.body.order.id).toBe(first.body.order.id);
    // the same key straight at the service (Redis replay cache gone): still one sale
    const { SalesService } = await import('../src/modules/payments/sales.service.js');
    const again = await t
      .get(SalesService)
      .sell({ userId: c.id, typeId: w.types.p8.id, method: 'cash' }, ids.admin!, `sale-${c.id}`);
    expect(again.order.id).toBe(first.body.order.id);
    expect(await t.prisma.membership.count({ where: { userId: c.id } })).toBe(1);
    expect(await t.prisma.order.count({ where: { userId: c.id } })).toBe(1);

    const orders = await http()
      .get(`/admin/clients/${c.id}/orders`)
      .set('Authorization', as('admin'))
      .expect(200);
    expect(orders.body[0]).toMatchObject({ provider: 'cash', soldByName: 'Тест Клиентка' });
    await expectBalancesMatchLedger(t.prisma);
  });

  it('refuses an archived type and an unknown client; the price never comes from the client', async () => {
    const c = await makeUser(t.prisma);
    const archived = await t.prisma.membershipType.create({
      data: { nameRu: 'Старый', nameKk: 'Ескі', validityDays: 30, priceKzt: 1, isArchived: true },
    });
    await http()
      .post('/admin/sales')
      .set('Authorization', as('admin'))
      .send({ userId: c.id, typeId: archived.id, method: 'card_pos' })
      .expect(404);
    await http()
      .post('/admin/sales')
      .set('Authorization', as('admin'))
      .send({ userId: archived.id, typeId: w.types.p8.id, method: 'card_pos' })
      .expect(404);
    await http()
      .post('/admin/sales')
      .set('Authorization', as('admin'))
      .send({ userId: c.id, typeId: w.types.p8.id, method: 'kaspi_qr_pos', amountKzt: 1 })
      .expect(201)
      .expect((r) => expect(r.body.order.amountKzt).toBe(30000));
  });
});

describe('membership actions by staff', () => {
  it('adjust needs a comment; freeze, unfreeze and extend for the client; owner cancels', async () => {
    const c = await makeUser(t.prisma);
    const m = await giveMembership(t, c.id, w.types.p8.id);
    await http()
      .post(`/memberships/${m.id}/adjust`)
      .set('Authorization', as('admin'))
      .send({ deltaVisits: 2 })
      .expect(400);
    await http()
      .post(`/memberships/${m.id}/adjust`)
      .set('Authorization', as('admin'))
      .send({ deltaVisits: 2, comment: 'Подарок на день рождения' })
      .expect(200)
      .expect((r) => expect(r.body.visitsLeft).toBe(10));

    const frozen = await http()
      .post(`/admin/memberships/${m.id}/freeze`)
      .set('Authorization', as('admin'))
      .send({ days: 7, comment: 'Болеет' })
      .expect(200);
    expect(frozen.body.status).toBe('frozen');
    const ledger = await t.prisma.membershipLedger.findFirstOrThrow({
      where: { membershipId: m.id, op: 'freeze' },
    });
    expect(ledger).toMatchObject({ actorId: ids.admin, comment: 'Болеет', deltaDays: 7 });
    await http()
      .post(`/admin/memberships/${m.id}/unfreeze`)
      .set('Authorization', as('admin'))
      .send({ comment: 'Выздоровела' })
      .expect(200)
      .expect((r) => expect(r.body.status).toBe('active'));

    const before = new Date(
      (await t.prisma.membership.findUniqueOrThrow({ where: { id: m.id } })).expiresAt!,
    );
    const ext = await http()
      .post(`/admin/memberships/${m.id}/extend`)
      .set('Authorization', as('admin'))
      .send({ days: 10, comment: 'Ремонт зала' })
      .expect(200);
    expect(new Date(ext.body.expiresAt).getTime() - before.getTime()).toBe(10 * DAY);

    const s = await w.session(DAY);
    const b = await t.get(BookingsService).book({
      userId: c.id,
      sessionId: s.id,
      source: 'app',
      actorId: c.id,
    });
    await http()
      .post(`/admin/memberships/${m.id}/cancel`)
      .set('Authorization', as('admin'))
      .send({ comment: 'Возврат' })
      .expect(403);
    const blocked = await http()
      .post(`/admin/memberships/${m.id}/cancel`)
      .set('Authorization', as('owner'))
      .send({ comment: 'Возврат' })
      .expect(409);
    expect(blocked.body.details.bookingIds).toEqual([b.id]);
    await t.get(BookingsService).cancel(b.id, { id: c.id, staff: false });
    const cancelled = await http()
      .post(`/admin/memberships/${m.id}/cancel`)
      .set('Authorization', as('owner'))
      .send({ comment: 'Возврат' })
      .expect(200);
    expect(cancelled.body).toMatchObject({ status: 'cancelled', visitsLeft: 0 });
    await http()
      .post(`/admin/memberships/${m.id}/extend`)
      .set('Authorization', as('admin'))
      .send({ days: 1, comment: 'Ошибка' })
      .expect(422);
    await http()
      .post(`/admin/memberships/${m.id}/cancel`)
      .set('Authorization', as('owner'))
      .send({ comment: 'Ещё раз' })
      .expect(422);
    expect(
      await t.prisma.auditLog.findMany({
        where: { entityId: m.id },
        select: { action: true },
        orderBy: { createdAt: 'asc' },
      }),
    ).toEqual(
      ['manual_adjust', 'freeze', 'unfreeze', 'extend', 'cancel'].map((action) => ({ action })),
    );
    await expectBalancesMatchLedger(t.prisma);
  });
});

describe('merging duplicate cards', () => {
  it('moves bookings, memberships, orders and notes; closes the duplicate', async () => {
    const main = await makeUser(t.prisma, ['client'], { phone: null, firstName: null });
    const dup = await makeUser(t.prisma);
    const m = await giveMembership(t, dup.id, w.types.p8.id);
    const s = await w.session(DAY);
    await t
      .get(BookingsService)
      .book({ userId: dup.id, sessionId: s.id, source: 'app', actorId: dup.id });
    await http()
      .post(`/admin/clients/${dup.id}/notes`)
      .set('Authorization', as('admin'))
      .send({ body: 'Дубль из Altegio' })
      .expect(201);
    await http()
      .post('/admin/sales')
      .set('Authorization', as('admin'))
      .send({ userId: dup.id, typeId: w.types.p1.id, method: 'cash' })
      .expect(201);

    const r = await http()
      .post(`/admin/clients/${main.id}/merge`)
      .set('Authorization', as('admin'))
      .send({ duplicateId: dup.id, comment: 'Один человек, два номера' })
      .expect(200);
    expect(r.body).toEqual({ bookings: 1, memberships: 2, orders: 1, checkins: 0 });
    const merged = await t.prisma.user.findUniqueOrThrow({ where: { id: dup.id } });
    expect(merged).toMatchObject({ mergedIntoId: main.id, phone: null });
    const after = await t.prisma.user.findUniqueOrThrow({ where: { id: main.id } });
    expect(after.phone).toBe(dup.phone); // the main card had none
    expect(after.firstName).toBe('Тест');
    expect((await t.prisma.membership.findUniqueOrThrow({ where: { id: m.id } })).userId).toBe(
      main.id,
    );
    const card = await http()
      .get(`/admin/clients/${main.id}`)
      .set('Authorization', as('admin'))
      .expect(200);
    expect(card.body.notes[0].body).toBe('Дубль из Altegio');
    const search = await http()
      .get('/admin/clients')
      .query({ q: dup.phone })
      .set('Authorization', as('admin'))
      .expect(200);
    expect(search.body.items.map((i: { id: string }) => i.id)).toEqual([main.id]);
    await http()
      .post(`/admin/clients/${main.id}/merge`)
      .set('Authorization', as('admin'))
      .send({ duplicateId: dup.id, comment: 'Повтор' })
      .expect(422);
    await expectBalancesMatchLedger(t.prisma);
  });

  it('refuses the same card, staff cards and two bookings on one class', async () => {
    const a = await makeUser(t.prisma);
    const b = await makeUser(t.prisma);
    const send = (main: string, duplicateId: string) =>
      http()
        .post(`/admin/clients/${main}/merge`)
        .set('Authorization', as('admin'))
        .send({ duplicateId, comment: 'Проверка' });
    await send(a.id, a.id).expect(422);
    await send(a.id, ids.trainer!).expect(422);
    await giveMembership(t, a.id, w.types.unlim.id);
    await giveMembership(t, b.id, w.types.unlim.id);
    const s = await w.session(DAY);
    const bookings = t.get(BookingsService);
    await bookings.book({ userId: a.id, sessionId: s.id, source: 'app', actorId: a.id });
    await bookings.book({ userId: b.id, sessionId: s.id, source: 'app', actorId: b.id });
    const r = await send(a.id, b.id).expect(422);
    expect(r.body.details).toMatchObject({ reason: 'same_session', sessionIds: [s.id] });
  });
});

describe('catalog of membership types (owner)', () => {
  it('creates, edits, archives and reorders; bought ones keep working', async () => {
    const input = {
      nameRu: '4 занятия',
      nameKk: '4 сабақ',
      descriptionRu: null,
      descriptionKk: null,
      visitsCount: 4,
      validityDays: 30,
      priceKzt: 18000,
      maxPerDay: null,
      maxPerWeek: null,
      freezeDaysAllowed: 0,
      activation: 'on_purchase',
      isOnlineSale: true,
      isTrial: false,
      badge: null,
      classTypeIds: [w.stretch.id],
    };
    const created = await http()
      .post('/admin/membership-types')
      .set('Authorization', as('owner'))
      .send(input)
      .expect(201);
    expect(created.body).toMatchObject({ ...input, pricePerVisitKzt: 4500, soldCount: 0 });
    const c = await makeUser(t.prisma);
    const m = await giveMembership(t, c.id, created.body.id);
    const edited = await http()
      .patch(`/admin/membership-types/${created.body.id}`)
      .set('Authorization', as('owner'))
      .send({ priceKzt: 20000, classTypeIds: [w.stretch.id, w.pilates.id], isArchived: true })
      .expect(200);
    expect(edited.body).toMatchObject({ priceKzt: 20000, isArchived: true, soldCount: 1 });
    expect(edited.body.classTypeIds).toHaveLength(2);
    expect((await t.prisma.membership.findUniqueOrThrow({ where: { id: m.id } })).status).toBe(
      'active',
    );
    const catalog = await http().get('/membership-types').expect(200);
    expect(catalog.body.map((x: { id: string }) => x.id)).not.toContain(created.body.id);

    const list = await http()
      .get('/admin/membership-types')
      .set('Authorization', as('admin'))
      .expect(200);
    const reversed = list.body.map((x: { id: string }) => x.id).reverse();
    const reordered = await http()
      .post('/admin/membership-types/reorder')
      .set('Authorization', as('owner'))
      .send({ ids: reversed })
      .expect(200);
    const active = reordered.body.filter((x: { isArchived: boolean }) => !x.isArchived);
    expect(active.map((x: { id: string }) => x.id)).toEqual(
      reversed.filter((id: string) => active.some((x: { id: string }) => x.id === id)),
    );
    await http()
      .patch(`/admin/membership-types/${c.id}`)
      .set('Authorization', as('owner'))
      .send({ priceKzt: 1 })
      .expect(404);
  });
});

describe('directories', () => {
  it('class types with goals, goals, rooms, branches', async () => {
    const goal = await http()
      .post('/admin/goals')
      .set('Authorization', as('admin'))
      .send({
        code: `g_${Date.now()}`,
        nameRu: 'Баланс',
        nameKk: 'Тепе-теңдік',
        sort: 50,
        isActive: true,
      })
      .expect(201);
    await http()
      .post('/admin/goals')
      .set('Authorization', as('admin'))
      .send({ ...goal.body, id: undefined })
      .expect(409);
    await http()
      .patch(`/admin/goals/${goal.body.id}`)
      .set('Authorization', as('admin'))
      .send({ isActive: false })
      .expect(200)
      .expect((r) => expect(r.body.isActive).toBe(false));

    const ct = await http()
      .post('/admin/class-types')
      .set('Authorization', as('admin'))
      .send({
        nameRu: 'Йога',
        nameKk: 'Йога',
        descriptionRu: 'Мягкая практика',
        descriptionKk: null,
        whatToBringRu: 'Коврик',
        whatToBringKk: null,
        color: '#AABBCC',
        imageUrl: null,
        level: 'beginner',
        goalIds: [goal.body.id],
      })
      .expect(201);
    expect(ct.body.goalIds).toEqual([goal.body.id]);
    const archived = await http()
      .patch(`/admin/class-types/${ct.body.id}`)
      .set('Authorization', as('admin'))
      .send({ isArchived: true, goalIds: [] })
      .expect(200);
    expect(archived.body).toMatchObject({ isArchived: true, goalIds: [] });
    const pub = await http().get('/class-types').expect(200);
    expect(pub.body.map((x: { id: string }) => x.id)).not.toContain(ct.body.id);
    await http()
      .post('/admin/class-types')
      .set('Authorization', as('admin'))
      .send({ ...ct.body, id: undefined, isArchived: undefined, color: 'red' })
      .expect(400);

    const room = await http()
      .post('/admin/rooms')
      .set('Authorization', as('admin'))
      .send({ branchId: w.branch.id, name: 'Малый', defaultCapacity: 6, isActive: true })
      .expect(201);
    await http()
      .patch(`/admin/rooms/${room.body.id}`)
      .set('Authorization', as('admin'))
      .send({ defaultCapacity: 7 })
      .expect(200)
      .expect((r) => expect(r.body.defaultCapacity).toBe(7));
    const rooms = await http()
      .get('/admin/rooms')
      .query({ branchId: w.branch.id })
      .set('Authorization', as('admin'))
      .expect(200);
    expect(rooms.body.every((r: { branchId: string }) => r.branchId === w.branch.id)).toBe(true);

    const branch = await http()
      .post('/admin/branches')
      .set('Authorization', as('owner'))
      .send({
        name: 'Есиль',
        address: 'пр. Мангилик Ел, 1',
        timezone: 'Asia/Almaty',
        lat: 51.1,
        lng: 71.4,
        isActive: true,
      })
      .expect(201);
    expect(branch.body).toMatchObject({ name: 'Есиль', lat: 51.1 });
    await http()
      .patch(`/admin/branches/${branch.body.id}`)
      .set('Authorization', as('owner'))
      .send({ timezone: 'Mars/Olympus' })
      .expect(400);
    await http()
      .post('/admin/branches')
      .set('Authorization', as('admin'))
      .send({
        name: 'X',
        address: null,
        timezone: 'Asia/Almaty',
        lat: null,
        lng: null,
        isActive: true,
      })
      .expect(403);
  });

  it('a trainer from an existing client card gets the role; a new phone makes a new card', async () => {
    const client = await makeUser(t.prisma);
    const body = {
      phone: client.phone,
      firstName: 'Алина',
      lastName: 'Ким',
      bioRu: 'Стретчинг 5 лет',
      bioKk: null,
      photoUrl: null,
      classTypeIds: [w.stretch.id],
      isActive: true,
    };
    const tr = await http()
      .post('/admin/trainers')
      .set('Authorization', as('admin'))
      .send(body)
      .expect(201);
    expect(tr.body).toMatchObject({
      userId: client.id,
      firstName: 'Тест',
      bioRu: 'Стретчинг 5 лет',
    });
    expect((await t.prisma.user.findUniqueOrThrow({ where: { id: client.id } })).roles).toEqual([
      'client',
      'trainer',
    ]);
    await http().post('/admin/trainers').set('Authorization', as('admin')).send(body).expect(409);
    const fresh = await http()
      .post('/admin/trainers')
      .set('Authorization', as('admin'))
      .send({ ...body, phone: nextPhone() })
      .expect(201);
    expect(fresh.body.firstName).toBe('Алина');
    const edited = await http()
      .patch(`/admin/trainers/${tr.body.id}`)
      .set('Authorization', as('admin'))
      .send({ firstName: 'Алина', classTypeIds: [w.pilates.id], isActive: false })
      .expect(200);
    expect(edited.body).toMatchObject({
      firstName: 'Алина',
      classTypeIds: [w.pilates.id],
      isActive: false,
    });
  });
});

describe('staff and roles (owner)', () => {
  it('adds staff by phone, changes roles, signs them out; the last owner keeps the role', async () => {
    const phone = nextPhone();
    const added = await http()
      .post('/admin/staff')
      .set('Authorization', as('owner'))
      .send({ phone, firstName: 'Дана', lastName: 'Админ', roles: ['admin'] })
      .expect(201);
    expect(added.body.roles).toEqual(['client', 'admin']);
    const list = await http().get('/admin/staff').set('Authorization', as('owner')).expect(200);
    expect(list.body.map((s: { userId: string }) => s.userId)).toContain(added.body.userId);

    await t.get((await import('../src/modules/auth/tokens.service.js')).TokensService).issue({
      id: added.body.userId,
      roles: ['admin'],
    });
    const demoted = await http()
      .put(`/admin/staff/${added.body.userId}/roles`)
      .set('Authorization', as('owner'))
      .send({ roles: ['trainer'] })
      .expect(200);
    expect(demoted.body.roles).toEqual(['client', 'trainer']);
    expect(
      await t.prisma.refreshToken.count({ where: { userId: added.body.userId, revokedAt: null } }),
    ).toBe(0);

    // all owners but one lose the role, then the last one is protected
    const owners = await t.prisma.user.findMany({ where: { roles: { has: 'owner' } } });
    for (const o of owners.slice(1)) {
      await t.prisma.user.update({
        where: { id: o.id },
        data: { roles: { set: o.roles.filter((r) => r !== 'owner') } },
      });
    }
    const last = owners[0]!;
    const r = await http()
      .put(`/admin/staff/${last.id}/roles`)
      .set('Authorization', as('owner'))
      .send({ roles: [] })
      .expect(409);
    expect(r.body.code).toBe('LAST_OWNER');
    for (const o of owners.slice(1)) {
      await t.prisma.user.update({ where: { id: o.id }, data: { roles: { set: o.roles } } });
    }
  });
});

describe('content: banners, legal texts, uploads, audit', () => {
  it('banners CRUD and the app sees only the current ones', async () => {
    const now = t.clock.now().getTime();
    const b = await http()
      .post('/admin/banners')
      .set('Authorization', as('admin'))
      .send({
        branchId: null,
        titleRu: 'Скидка 20%',
        titleKk: '20% жеңілдік',
        imageUrl: 'https://s3.example.kz/elastica/banner/a.jpg',
        link: null,
        startsAt: new Date(now - DAY).toISOString(),
        endsAt: new Date(now + DAY).toISOString(),
        sort: 1,
      })
      .expect(201);
    let app = await http().get('/banners').expect(200);
    expect(app.body.map((x: { id: string }) => x.id)).toContain(b.body.id);
    await http()
      .patch(`/admin/banners/${b.body.id}`)
      .set('Authorization', as('admin'))
      .send({ endsAt: new Date(now - HOUR).toISOString() })
      .expect(200);
    app = await http().get('/banners').expect(200);
    expect(app.body.map((x: { id: string }) => x.id)).not.toContain(b.body.id);
    await http()
      .delete(`/admin/banners/${b.body.id}`)
      .set('Authorization', as('admin'))
      .expect(204);
    await http()
      .patch(`/admin/banners/${b.body.id}`)
      .set('Authorization', as('admin'))
      .send({ sort: 2 })
      .expect(404);
  });

  it('a new legal version is published and old versions stay', async () => {
    const publish = (bodyRu: string) =>
      http()
        .post('/admin/legal')
        .set('Authorization', as('owner'))
        .send({ kind: 'studio_rules', bodyRu, bodyKk: 'Ережелер' })
        .expect(201);
    const v1 = await publish('Правила v1');
    const v2 = await publish('Правила v2');
    expect(v2.body.version).toBe(`${v1.body.version}.2`);
    const app = await http().get('/legal/studio_rules').expect(200);
    expect(app.body).toMatchObject({ bodyRu: 'Правила v2', version: v2.body.version });
    const all = await http().get('/admin/legal').set('Authorization', as('admin')).expect(200);
    expect(
      all.body.filter((d: { kind: string }) => d.kind === 'studio_rules').length,
    ).toBeGreaterThanOrEqual(2);
  });

  it('upload ticket: presigned PUT, or a clear error without S3_PUBLIC_URL', async () => {
    const req = { kind: 'trainer', contentType: 'image/jpeg', size: 1000 };
    const { ENV } = await import('../src/config/env.js');
    const env = t.get(ENV as never) as { S3_PUBLIC_URL?: string };
    const saved = env.S3_PUBLIC_URL;
    env.S3_PUBLIC_URL = undefined;
    const off = await http()
      .post('/admin/uploads')
      .set('Authorization', as('admin'))
      .send(req)
      .expect(503);
    expect(off.body.code).toBe('UPLOAD_UNAVAILABLE');
    env.S3_PUBLIC_URL = 'https://s3.example.kz/elastica/';
    const r = await http()
      .post('/admin/uploads')
      .set('Authorization', as('admin'))
      .send(req)
      .expect(200);
    expect(r.body.publicUrl).toMatch(
      /^https:\/\/s3\.example\.kz\/elastica\/trainer\/[0-9a-f-]+\.jpg$/,
    );
    expect(r.body.uploadUrl).toContain('X-Amz-Signature=');
    await http()
      .post('/admin/uploads')
      .set('Authorization', as('admin'))
      .send({ ...req, size: 6 * 1024 * 1024 })
      .expect(400);
    env.S3_PUBLIC_URL = saved;
  });

  it('audit log: filter by actor, entity and dates', async () => {
    const r = await http()
      .get('/admin/audit')
      .query({ actorId: ids.owner, entity: 'membership_type', pageSize: 100 })
      .set('Authorization', as('admin'))
      .expect(200);
    expect(r.body.total).toBeGreaterThan(0);
    expect(r.body.items.every((i: { actorId: string }) => i.actorId === ids.owner)).toBe(true);
    expect(r.body.items[0]).toMatchObject({ actorName: 'Тест Клиентка' });
    const empty = await http()
      .get('/admin/audit')
      .query({
        from: new Date(t.clock.now().getTime() + DAY).toISOString(),
        to: new Date(t.clock.now().getTime() + 2 * DAY).toISOString(),
      })
      .set('Authorization', as('admin'))
      .expect(200);
    expect(empty.body.total).toBe(0);
  });
});

describe('schedule service is untouched by the admin views', () => {
  it('generation from templates still runs', async () => {
    expect(await t.get(ScheduleService).generateFromTemplates()).toBeGreaterThanOrEqual(0);
  });
});
