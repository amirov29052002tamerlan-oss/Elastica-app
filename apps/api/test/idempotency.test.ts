import request from 'supertest';
import {
  DAY,
  type TestApp,
  type World,
  bootApp,
  giveMembership,
  makeUser,
  makeWorld,
  tokenFor,
} from './fixtures.js';

let t: TestApp;
let w: World;

beforeAll(async () => {
  t = await bootApp();
  w = await makeWorld(t);
});

afterAll(async () => {
  await t?.close();
});

describe('Idempotency-Key', () => {
  it('a repeated request returns the first response and creates nothing new', async () => {
    const u = await makeUser(t.prisma);
    await giveMembership(t, u.id, w.types.p8.id);
    const s = await w.session(DAY);
    const auth = `Bearer ${await tokenFor(t, u)}`;
    const send = () =>
      request(t.app.getHttpServer())
        .post('/bookings')
        .set('Authorization', auth)
        .set('Idempotency-Key', `book-${s.id}`)
        .send({ sessionId: s.id });
    const first = await send().expect(201);
    const second = await send().expect(201);
    expect(second.body.id).toBe(first.body.id);
    expect(second.headers['idempotent-replayed']).toBe('true');
    expect(await t.prisma.booking.count({ where: { sessionId: s.id } })).toBe(1);
  });

  it('the same key with another body is a conflict; a bad key is refused', async () => {
    const u = await makeUser(t.prisma);
    await giveMembership(t, u.id, w.types.p8.id);
    const [s1, s2] = [await w.session(DAY), await w.session(2 * DAY)];
    const auth = `Bearer ${await tokenFor(t, u)}`;
    await request(t.app.getHttpServer())
      .post('/bookings')
      .set('Authorization', auth)
      .set('Idempotency-Key', 'k-reused-1')
      .send({ sessionId: s1.id })
      .expect(201);
    const r = await request(t.app.getHttpServer())
      .post('/bookings')
      .set('Authorization', auth)
      .set('Idempotency-Key', 'k-reused-1')
      .send({ sessionId: s2.id })
      .expect(409);
    expect(r.body.code).toBe('IDEMPOTENCY_CONFLICT');
    const bad = await request(t.app.getHttpServer())
      .post('/bookings')
      .set('Authorization', auth)
      .set('Idempotency-Key', 'x')
      .send({ sessionId: s2.id })
      .expect(400);
    expect(bad.body.code).toBe('VALIDATION_FAILED');
  });

  it('a failed request frees the key for a retry', async () => {
    const u = await makeUser(t.prisma);
    const s = await w.session(DAY);
    const auth = `Bearer ${await tokenFor(t, u)}`;
    const send = () =>
      request(t.app.getHttpServer())
        .post('/bookings')
        .set('Authorization', auth)
        .set('Idempotency-Key', 'retry-after-buy')
        .send({ sessionId: s.id });
    expect((await send().expect(422)).body.code).toBe('NO_MEMBERSHIP');
    await giveMembership(t, u.id, w.types.p8.id);
    await send().expect(201);
  });

  it('keys are per user', async () => {
    const s = await w.session(DAY);
    for (let i = 0; i < 2; i++) {
      const u = await makeUser(t.prisma);
      await giveMembership(t, u.id, w.types.p8.id);
      await request(t.app.getHttpServer())
        .post('/bookings')
        .set('Authorization', `Bearer ${await tokenFor(t, u)}`)
        .set('Idempotency-Key', 'same-key-for-everyone')
        .send({ sessionId: s.id })
        .expect(201);
    }
  });
});
