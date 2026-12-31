import request from 'supertest';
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
  setSettings,
  tokenFor,
} from './fixtures.js';

// Stage 3: endpoints the client app needs on top of stages 1-2.

let t: TestApp;
let w: World;
const http = () => request(t.app.getHttpServer());

beforeAll(async () => {
  t = await bootApp();
  w = await makeWorld(t);
});

afterAll(async () => {
  await t?.close();
});

describe('GET /app-config', () => {
  it('is public and exposes only the rules the app needs', async () => {
    const restore = await setSettings(t, {
      free_cancel_hours: 6,
      studio_contacts: {
        phone: '+77001112233',
        whatsapp: null,
        instagram: 'elastica',
        two_gis_url: null,
      },
    });
    // other files may have run the seed: this test owns the privacy text
    await t.prisma.legalDocument.deleteMany({ where: { kind: 'privacy' } });
    await t.prisma.legalDocument.create({
      data: {
        kind: 'privacy',
        version: 'v-test',
        bodyRu: 'Политика',
        bodyKk: 'Саясат',
        publishedAt: new Date(t.clock.now().getTime() - HOUR),
      },
    });
    const res = await http().get('/app-config').expect(200);
    expect(res.body).toMatchObject({
      freeCancelHours: 6,
      checkinOpenMin: 30,
      checkinCloseMin: 15,
      contacts: { phone: '+77001112233', instagram: 'elastica', whatsapp: null },
    });
    expect(res.body.legal).toContainEqual({ kind: 'privacy', version: 'v-test' });
    expect(res.body.branches.some((b: { id: string }) => b.id === w.branch.id)).toBe(true);
    // staff-only settings and secrets never leave the server
    expect(JSON.stringify(res.body)).not.toMatch(/otp_|qr_secret|qrSecret|altegio/i);
    await restore();
  });
});

describe('GET /legal/:kind', () => {
  it('returns the latest published version and hides drafts', async () => {
    const now = t.clock.now().getTime();
    await t.prisma.legalDocument.deleteMany({ where: { kind: 'offer' } });
    await t.prisma.legalDocument.createMany({
      data: [
        {
          kind: 'offer',
          version: 'o1',
          bodyRu: 'Старая',
          bodyKk: 'Ескі',
          publishedAt: new Date(now - DAY),
        },
        {
          kind: 'offer',
          version: 'o2',
          bodyRu: 'Новая',
          bodyKk: 'Жаңа',
          publishedAt: new Date(now - HOUR),
        },
        { kind: 'offer', version: 'o3', bodyRu: 'Черновик', bodyKk: 'Жоба', publishedAt: null },
      ],
    });
    const res = await http().get('/legal/offer').expect(200);
    expect(res.body).toMatchObject({ kind: 'offer', version: 'o2', bodyRu: 'Новая' });
  });

  it('rejects an unknown kind', async () => {
    const res = await http().get('/legal/secrets').expect(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
  });
});

describe('GET /banners', () => {
  it('shows only banners active now, for all branches or the asked one', async () => {
    const now = t.clock.now().getTime();
    const mk = (titleRu: string, extra: object) =>
      t.prisma.banner.create({
        data: { titleRu, titleKk: titleRu, imageUrl: 'http://x/y.jpg', ...extra },
      });
    await mk('live', { startsAt: new Date(now - HOUR), endsAt: new Date(now + HOUR) });
    await mk('future', { startsAt: new Date(now + HOUR) });
    await mk('past', { endsAt: new Date(now - HOUR) });
    await mk('mine', { branchId: w.branch.id });
    const other = await t.prisma.branch.create({ data: { name: 'Other', qrSecretEnc: 'x' } });
    await mk('other', { branchId: other.id });

    const all = (await http().get('/banners').expect(200)).body.map(
      (b: { titleRu: string }) => b.titleRu,
    );
    expect(all).toContain('live');
    expect(all).not.toContain('future');
    expect(all).not.toContain('past');
    expect(all).not.toContain('mine');

    const mine = (await http().get(`/banners?branchId=${w.branch.id}`).expect(200)).body.map(
      (b: { titleRu: string }) => b.titleRu,
    );
    expect(mine).toEqual(expect.arrayContaining(['live', 'mine']));
    expect(mine).not.toContain('other');
  });
});

describe('catalogs and goals', () => {
  it('class types and sessions carry goal codes for «Подходит вам»', async () => {
    const goal = await t.prisma.goal.upsert({
      where: { code: 'flexibility' },
      update: {},
      create: { code: 'flexibility', nameRu: 'Гибкость', nameKk: 'Икемділік' },
    });
    await t.prisma.classTypeGoal.create({ data: { classTypeId: w.stretch.id, goalId: goal.id } });
    const types = (await http().get('/class-types').expect(200)).body;
    expect(types.find((c: { id: string }) => c.id === w.stretch.id).goals).toEqual(['flexibility']);

    const s = await w.session(3 * HOUR);
    const list = (await http().get(`/sessions?branchId=${w.branch.id}`).expect(200)).body;
    expect(list.find((x: { id: string }) => x.id === s.id).classType.goals).toEqual([
      'flexibility',
    ]);
  });

  it('lists active trainers with their class types', async () => {
    await t.prisma.trainerClassType.create({
      data: { trainerId: w.trainer.id, classTypeId: w.pilates.id },
    });
    const list = (await http().get('/trainers').expect(200)).body;
    expect(list.find((x: { id: string }) => x.id === w.trainer.id)).toMatchObject({
      firstName: 'Тест',
      classTypeIds: [w.pilates.id],
    });
  });
});

describe('GET /me/stats', () => {
  async function visit(userId: string, at: Date, classTypeId: string) {
    const s = await t.prisma.classSession.create({
      data: {
        branchId: w.branch.id,
        classTypeId,
        trainerId: w.trainer.id,
        roomId: (
          await t.prisma.room.create({
            data: { branchId: w.branch.id, name: 'S', defaultCapacity: 5 },
          })
        ).id,
        startsAt: at,
        endsAt: new Date(at.getTime() + HOUR),
        capacity: 5,
      },
    });
    const b = await t.prisma.booking.create({
      data: { sessionId: s.id, userId, status: 'attended' },
    });
    await t.prisma.checkin.create({
      data: { bookingId: b.id, userId, branchId: w.branch.id, method: 'manual' },
    });
  }

  it('counts month, total, week streak and favourite class types', async () => {
    const u = await makeUser(t.prisma);
    // clock: Monday 2026-12-14 08:00 Almaty
    await visit(u.id, new Date('2026-12-14T02:00:00Z'), w.stretch.id); // this week
    await visit(u.id, new Date('2026-12-09T14:00:00Z'), w.stretch.id); // last week
    await visit(u.id, new Date('2026-12-02T14:00:00Z'), w.pilates.id); // 2 weeks ago
    await visit(u.id, new Date('2026-11-11T14:00:00Z'), w.stretch.id); // gap
    const res = await http()
      .get('/me/stats')
      .set('Authorization', `Bearer ${await tokenFor(t, u)}`)
      .expect(200);
    expect(res.body).toMatchObject({ month: 3, total: 4, streakWeeks: 3, bestStreakWeeks: 3 });
    expect(res.body.favorites[0]).toMatchObject({ classTypeId: w.stretch.id, count: 3 });
    expect(res.body.favorites[1]).toMatchObject({ classTypeId: w.pilates.id, count: 1 });
  });

  it('is empty for a new client', async () => {
    const u = await makeUser(t.prisma);
    const res = await http()
      .get('/me/stats')
      .set('Authorization', `Bearer ${await tokenFor(t, u)}`)
      .expect(200);
    expect(res.body).toEqual({
      month: 0,
      total: 0,
      streakWeeks: 0,
      bestStreakWeeks: 0,
      favorites: [],
    });
  });
});

describe('DELETE /me', () => {
  it('anonymizes the client, frees her seats and keeps the financial records', async () => {
    const u = await makeUser(t.prisma);
    const token = await tokenFor(t, u);
    const m = await giveMembership(t, u.id, w.types.p8.id);
    const s = await w.session(2 * HOUR); // inside the late-cancel window: still free here
    await http()
      .post('/bookings')
      .set('Authorization', `Bearer ${token}`)
      .send({ sessionId: s.id })
      .expect(201);
    await t.prisma.pushToken.create({
      data: { userId: u.id, token: `ExponentPushToken[${u.id}]`, platform: 'ios' },
    });

    // what staff wrote about her, and her old phone in the audit log
    const admin = await makeUser(t.prisma, ['client', 'admin']);
    await t.prisma.clientNote.create({
      data: { clientId: u.id, authorId: admin.id, body: 'note' },
    });
    await t.prisma.auditLog.createMany({
      data: [
        {
          actorId: admin.id,
          entity: 'user',
          entityId: u.id,
          action: 'update',
          before: { phone: u.phone },
        },
        {
          actorId: admin.id,
          entity: 'client_note',
          entityId: 'x',
          action: 'delete',
          before: { clientId: u.id, body: 'old' },
        },
      ],
    });

    await http().delete('/me').set('Authorization', `Bearer ${token}`).expect(204);

    expect(await t.prisma.clientNote.count({ where: { clientId: u.id } })).toBe(0);
    const audit = await t.prisma.auditLog.findMany({ where: { actorId: admin.id } });
    expect(audit).toHaveLength(2);
    expect(audit.every((a) => a.before === null)).toBe(true);
    const after = await t.prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(after).toMatchObject({ phone: null, firstName: null, lastName: null, birthDate: null });
    expect(after.deletedAt).not.toBeNull();
    expect(await t.prisma.pushToken.count({ where: { userId: u.id } })).toBe(0);
    const booking = await t.prisma.booking.findFirstOrThrow({ where: { userId: u.id } });
    expect(booking.status).toBe('cancelled');
    const mm = await t.prisma.membership.findUniqueOrThrow({ where: { id: m.id } });
    expect(mm).toMatchObject({ visitsLeft: 8, reserved: 0 });
    expect(
      await t.prisma.membershipLedger.count({ where: { membershipId: m.id } }),
    ).toBeGreaterThan(0);
    expect(await t.prisma.auditLog.count({ where: { entityId: u.id, action: 'anonymize' } })).toBe(
      1,
    );
    await expectBalancesMatchLedger(t.prisma);

    await http().get('/me').set('Authorization', `Bearer ${token}`).expect(404);
    await http().delete('/me').set('Authorization', `Bearer ${token}`).expect(404);
  });

  it('frees the phone number for a new sign-up', async () => {
    const u = await makeUser(t.prisma);
    const phone = u.phone!;
    await http()
      .delete('/me')
      .set('Authorization', `Bearer ${await tokenFor(t, u)}`)
      .expect(204);
    expect(await t.prisma.user.findUnique({ where: { phone } })).toBeNull();
  });

  it('refuses staff accounts', async () => {
    const admin = await makeUser(t.prisma, ['client', 'admin']);
    const res = await http()
      .delete('/me')
      .set('Authorization', `Bearer ${await tokenFor(t, admin)}`)
      .expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });
});
