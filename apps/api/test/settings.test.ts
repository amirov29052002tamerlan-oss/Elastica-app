import request from 'supertest';
import { SettingsService } from '../src/modules/settings/settings.service.js';
import { type TestApp, bootApp, makeUser, makeWorld, tokenFor } from './fixtures.js';

let t: TestApp;

beforeAll(async () => {
  t = await bootApp();
});

afterAll(async () => {
  await t?.close();
});

describe('settings', () => {
  it('owner changes a rule, audited; admin may read but not write', async () => {
    const owner = await makeUser(t.prisma, ['owner']);
    const admin = await makeUser(t.prisma, ['admin']);
    const before = (await t.get(SettingsService).get()).free_cancel_hours;
    const r = await request(t.app.getHttpServer())
      .patch('/settings')
      .set('Authorization', `Bearer ${await tokenFor(t, owner)}`)
      .send({ free_cancel_hours: 6 })
      .expect(200);
    expect(r.body.free_cancel_hours).toBe(6);
    expect(await t.prisma.auditLog.count({ where: { actorId: owner.id, entity: 'setting' } })).toBe(
      1,
    );
    const read = await request(t.app.getHttpServer())
      .get('/settings')
      .set('Authorization', `Bearer ${await tokenFor(t, admin)}`)
      .expect(200);
    expect(read.body.free_cancel_hours).toBe(6);
    await request(t.app.getHttpServer())
      .patch('/settings')
      .set('Authorization', `Bearer ${await tokenFor(t, admin)}`)
      .send({ free_cancel_hours: 1 })
      .expect(403);
    await t.get(SettingsService).update({ free_cancel_hours: before }, owner.id);
  });

  it('rejects unknown keys and bad values', async () => {
    const owner = await makeUser(t.prisma, ['owner']);
    const auth = `Bearer ${await tokenFor(t, owner)}`;
    const unknown = await request(t.app.getHttpServer())
      .patch('/settings')
      .set('Authorization', auth)
      .send({ nope: 1 })
      .expect(400);
    expect(unknown.body.details.keys).toEqual(['nope']);
    await request(t.app.getHttpServer())
      .patch('/settings')
      .set('Authorization', auth)
      .send({ max_active_bookings: 0 })
      .expect(400);
  });

  it('a branch value overrides the global one', async () => {
    const owner = await makeUser(t.prisma, ['owner']);
    const w = await makeWorld(t);
    const svc = t.get(SettingsService);
    await svc.update({ booking_window_days: 21 }, owner.id, w.branch.id);
    expect((await svc.get(w.branch.id)).booking_window_days).toBe(21);
    expect((await svc.get()).booking_window_days).toBe(14);
    await svc.update({ booking_window_days: 7 }, owner.id, w.branch.id);
    expect((await svc.get(w.branch.id)).booking_window_days).toBe(7);
  });
});
