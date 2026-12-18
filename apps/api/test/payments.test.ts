import request from 'supertest';
import type { Role } from '@elastica/shared';
import { loadEnv } from '../src/config/env.js';
import { BookingsService } from '../src/modules/bookings/bookings.service.js';
import { JobsService } from '../src/modules/jobs/jobs.service.js';
import { OrdersService } from '../src/modules/payments/orders.service.js';
import {
  KaspiDirectProvider,
  KaspiIntegratorProvider,
} from '../src/modules/payments/providers/kaspi-stubs.provider.js';
import { ManualKaspiProvider } from '../src/modules/payments/providers/manual-kaspi.provider.js';
import {
  MOCK_SIGNATURE_HEADER,
  type MockProvider,
  type MockWebhookBody,
} from '../src/modules/payments/providers/mock.provider.js';
import { PAYMENT_PROVIDER } from '../src/modules/payments/providers/payment-provider.js';
import {
  DAY,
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
import { testEnv } from './helpers.js';

let t: TestApp;
let w: World;
const auth: Partial<Record<Role, string>> = {};

const http = () => request(t.app.getHttpServer());
const as = (role: Role) => `Bearer ${auth[role]}`;
const mock = () => t.get<MockProvider>(PAYMENT_PROVIDER as never);

beforeAll(async () => {
  t = await bootApp();
  w = await makeWorld(t);
  for (const role of ['trainer', 'admin', 'owner'] as Role[]) {
    auth[role] = await tokenFor(t, await makeUser(t.prisma, ['client', role]));
  }
});

afterAll(async () => {
  await t?.close();
});

/** A new client with a token: each test buys on its own account (rate limit, open orders). */
async function client() {
  const user = await makeUser(t.prisma);
  return { user, auth: `Bearer ${await tokenFor(t, user)}` };
}

function createOrder(c: { auth: string }, typeId: string, key?: string) {
  const req = http().post('/orders').set('Authorization', c.auth);
  if (key) req.set('Idempotency-Key', key);
  return req.send({ typeId });
}

/** POSTs a webhook signed like the mock payment system does. */
function webhook(body: MockWebhookBody, opts: { badSignature?: boolean } = {}) {
  const { raw, signature } = mock().signWebhook(body);
  return http()
    .post('/payments/webhook/mock')
    .set('Content-Type', 'application/json')
    .set(MOCK_SIGNATURE_HEADER, opts.badSignature ? 'f'.repeat(64) : signature)
    .send(raw);
}

const paid = (o: { number: string; id: string; amountKzt: number }): MockWebhookBody => ({
  orderNumber: o.number,
  providerPaymentId: `mock_${o.id}`,
  amountKzt: o.amountKzt,
  status: 'paid',
});

const membershipsOf = (orderId: string) => t.prisma.membership.count({ where: { orderId } });

describe('creating an order', () => {
  it('takes the price from the catalog and hands out the payment link', async () => {
    const c = await client();
    const res = await createOrder(c, w.types.p8.id).expect(201);
    expect(res.body).toMatchObject({
      status: 'pending',
      amountKzt: 30000,
      typeId: w.types.p8.id,
      provider: 'mock',
      manual: false,
      membership: null,
    });
    expect(res.body.number).toMatch(/^E-\d{6}$/);
    expect(res.body.paymentUrl).toContain(`/payments/mock/${res.body.id}?sig=`);
    const ttl = new Date(res.body.expiresAt).getTime() - t.clock.now().getTime();
    expect(ttl).toBe(15 * MIN);
  });

  it('refuses an amount sent by the client', async () => {
    const c = await client();
    const res = await http()
      .post('/orders')
      .set('Authorization', c.auth)
      .send({ typeId: w.types.p8.id, amountKzt: 1 })
      .expect(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
  });

  it('refuses archived types and types not sold online', async () => {
    const c = await client();
    const archived = await t.prisma.membershipType.create({
      data: {
        nameRu: 'Старый',
        nameKk: 'Ескі',
        visitsCount: 4,
        validityDays: 30,
        priceKzt: 1000,
        isArchived: true,
      },
    });
    const offline = await t.prisma.membershipType.create({
      data: {
        nameRu: 'Только в студии',
        nameKk: 'Студияда',
        visitsCount: 4,
        validityDays: 30,
        priceKzt: 1000,
        isOnlineSale: false,
      },
    });
    for (const id of [archived.id, offline.id]) {
      const res = await createOrder(c, id).expect(422);
      expect(res.body.code).toBe('TYPE_NOT_ON_SALE');
    }
  });

  it('returns the open order of the same type instead of a second one', async () => {
    const c = await client();
    const a = await createOrder(c, w.types.p8.id).expect(201);
    const b = await createOrder(c, w.types.p8.id).expect(201);
    expect(b.body.id).toBe(a.body.id);
    const other = await createOrder(c, w.types.p1.id).expect(201);
    expect(other.body.id).not.toBe(a.body.id);
  });

  it('replays the same order for a repeated Idempotency-Key', async () => {
    const c = await client();
    const a = await createOrder(c, w.types.p1.id, 'buy-key-0001').expect(201);
    const b = await createOrder(c, w.types.p1.id, 'buy-key-0001').expect(201);
    expect(b.body.id).toBe(a.body.id);
    expect(await t.prisma.order.count({ where: { userId: c.user.id } })).toBe(1);
  });

  it('sells a trial once per client', async () => {
    const c = await client();
    const trial = await t.prisma.membershipType.create({
      data: {
        nameRu: 'Пробное',
        nameKk: 'Сынақ',
        visitsCount: 1,
        validityDays: 7,
        priceKzt: 2000,
        isTrial: true,
      },
    });
    const o = (await createOrder(c, trial.id).expect(201)).body;
    await webhook(paid(o)).expect(200);
    const again = await createOrder(c, trial.id).expect(422);
    expect(again.body.code).toBe('TRIAL_ALREADY_USED');

    const restore = await setSettings(t, { trial_once_per_client: false });
    try {
      await createOrder(c, trial.id).expect(201);
    } finally {
      await restore();
    }
  });

  it('is refused while online sale is off, and the app config says so', async () => {
    const c = await client();
    const restore = await setSettings(t, { online_sale_enabled: false });
    try {
      const res = await createOrder(c, w.types.p8.id).expect(422);
      expect(res.body.code).toBe('ONLINE_SALE_DISABLED');
      const cfg = await http().get('/app-config').expect(200);
      expect(cfg.body).toMatchObject({
        onlineSaleEnabled: false,
        paymentManual: false,
        paymentProvider: 'mock',
      });
    } finally {
      await restore();
    }
  });

  it('refuses a blocked client', async () => {
    const user = await makeUser(t.prisma, ['client'], { isBlocked: true });
    const res = await createOrder({ auth: `Bearer ${await tokenFor(t, user)}` }, w.types.p8.id);
    expect(res.status).toBe(403);
  });

  it('shows an order only to its owner', async () => {
    const a = await client();
    const b = await client();
    const o = (await createOrder(a, w.types.p8.id).expect(201)).body;
    await http().get(`/orders/${o.id}`).set('Authorization', b.auth).expect(404);
    await http().get(`/orders/${o.id}`).set('Authorization', a.auth).expect(200);
  });
});

describe('mock payment page', () => {
  it('pays through the page: the order is paid and the membership appears', async () => {
    const c = await client();
    const o = (await createOrder(c, w.types.p8.id).expect(201)).body;
    const url = new URL(o.paymentUrl);
    const page = await http()
      .get(url.pathname + url.search)
      .expect(200);
    expect(page.text).toContain('Оплатить');
    expect(page.text).toContain(o.number);
    await http()
      .get(`${url.pathname}?sig=${'0'.repeat(64)}`)
      .expect(404);

    await http().post(`${url.pathname}/pay${url.search}`).expect(200);
    const after = await http().get(`/orders/${o.id}`).set('Authorization', c.auth).expect(200);
    expect(after.body.status).toBe('paid');
    expect(after.body.membership).toMatchObject({
      visitsLeft: 8,
      visitsTotal: 8,
      status: 'active',
    });
    const ledger = await t.prisma.membershipLedger.findMany({
      where: { membershipId: after.body.membership.id },
    });
    expect(ledger.map((l) => l.op)).toEqual(['purchase']);
    const push = await t.prisma.notification.findFirst({
      where: { userId: c.user.id, type: 'payment_paid' },
    });
    expect(push?.body).toContain('8 занятий');
    const mine = await http().get('/me/orders').set('Authorization', c.auth).expect(200);
    expect(mine.body.map((x: { id: string }) => x.id)).toContain(o.id);
  });

  it('declines through the page', async () => {
    const c = await client();
    const o = (await createOrder(c, w.types.p8.id).expect(201)).body;
    const url = new URL(o.paymentUrl);
    await http().post(`${url.pathname}/decline${url.search}`).expect(200);
    const after = await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } });
    expect(after.status).toBe('failed');
    expect(after.cancelReason).toBe('provider_failed');
  });
});

describe('webhooks', () => {
  it('a valid webhook pays the order once; a repeated one changes nothing', async () => {
    const c = await client();
    const o = (await createOrder(c, w.types.p8.id).expect(201)).body;
    const first = await webhook(paid(o)).expect(200);
    expect(first.body.result).toBe('paid');
    const second = await webhook(paid(o)).expect(200);
    expect(second.body.result).toBe('duplicate');
    expect(await membershipsOf(o.id)).toBe(1);
    const events = await t.prisma.paymentEvent.findMany({ where: { orderId: o.id } });
    expect(events.map((e) => e.result).sort()).toEqual(['duplicate', 'paid']);
  });

  it('20 parallel webhooks for one order create exactly one membership', async () => {
    const c = await client();
    const o = (await createOrder(c, w.types.p8.id).expect(201)).body;
    const results = await Promise.all(Array.from({ length: 20 }, () => webhook(paid(o))));
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect(results.filter((r) => r.body.result === 'paid')).toHaveLength(1);
    expect(await membershipsOf(o.id)).toBe(1);
    await expectBalancesMatchLedger(t.prisma);
  });

  it('a bad signature is stored and ignored', async () => {
    const c = await client();
    const o = (await createOrder(c, w.types.p8.id).expect(201)).body;
    const res = await webhook(paid(o), { badSignature: true }).expect(200);
    expect(res.body.result).toBe('bad_signature');
    const order = await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } });
    expect(order.status).toBe('pending');
    const ev = await t.prisma.paymentEvent.findFirst({
      where: { signatureOk: false, result: 'bad_signature' },
      orderBy: { receivedAt: 'desc' },
    });
    expect(ev?.rawPayload).toMatchObject({ orderNumber: o.number });
  });

  it('a wrong amount is not paid and waits for review', async () => {
    const c = await client();
    const o = (await createOrder(c, w.types.p8.id).expect(201)).body;
    const res = await webhook({ ...paid(o), amountKzt: 100 }).expect(200);
    expect(res.body.result).toBe('amount_mismatch');
    const order = await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } });
    expect(order).toMatchObject({
      status: 'pending',
      needsReview: true,
      reviewReason: 'amount_mismatch',
    });
    expect(await membershipsOf(o.id)).toBe(0);
  });

  it('a payment after expiry is still settled and flagged paid_late', async () => {
    const c = await client();
    const o = (await createOrder(c, w.types.p8.id).expect(201)).body;
    t.clock.advance(16 * MIN);
    try {
      expect(await t.get(JobsService).jobs['orders-expire']!.run(t.clock.now())).toBeGreaterThan(0);
      expect((await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe(
        'expired',
      );
      const res = await webhook(paid(o)).expect(200);
      expect(res.body.result).toBe('paid_late');
      const order = await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } });
      expect(order).toMatchObject({
        status: 'paid',
        paidLate: true,
        needsReview: true,
        reviewReason: 'paid_late',
      });
      expect(await membershipsOf(o.id)).toBe(1);
    } finally {
      t.clock.advance(-16 * MIN);
    }
  });

  it('a payment after the client cancelled is settled too', async () => {
    const c = await client();
    const o = (await createOrder(c, w.types.p1.id).expect(201)).body;
    const cancelled = await http()
      .post(`/orders/${o.id}/cancel`)
      .set('Authorization', c.auth)
      .expect(200);
    expect(cancelled.body.status).toBe('failed');
    expect((await webhook(paid(o)).expect(200)).body.result).toBe('paid_late');
  });

  it('an unknown order is stored without an order', async () => {
    const res = await webhook({
      orderNumber: 'E-000000',
      providerPaymentId: 'mock_nobody',
      amountKzt: 100,
      status: 'paid',
    }).expect(200);
    expect(res.body.result).toBe('unknown_order');
  });

  it('an unknown provider path is 404', async () => {
    await http().post('/payments/webhook/paypal').send({}).expect(404);
  });
});

describe('admin: orders, confirmation, review', () => {
  it('lists orders for admin only, with the review filter and the badge count', async () => {
    const c = await client();
    const o = (await createOrder(c, w.types.p8.id).expect(201)).body;
    await webhook({ ...paid(o), amountKzt: 1 }).expect(200);
    for (const role of ['trainer'] as Role[]) {
      await http().get('/admin/orders').set('Authorization', as(role)).expect(403);
    }
    await http().get('/admin/orders').set('Authorization', c.auth).expect(403);
    const list = await http()
      .get('/admin/orders?needsReview=true&pageSize=100')
      .set('Authorization', as('admin'))
      .expect(200);
    const row = list.body.items.find((x: { id: string }) => x.id === o.id);
    expect(row).toMatchObject({
      needsReview: true,
      reviewReason: 'amount_mismatch',
      status: 'pending',
    });
    const byNumber = await http()
      .get(`/admin/orders?q=${o.number}`)
      .set('Authorization', as('admin'))
      .expect(200);
    expect(byNumber.body.items.map((x: { id: string }) => x.id)).toEqual([o.id]);
    const count = await http()
      .get('/admin/orders/review-count')
      .set('Authorization', as('admin'))
      .expect(200);
    expect(count.body.count).toBeGreaterThan(0);

    const detail = await http()
      .get(`/admin/orders/${o.id}`)
      .set('Authorization', as('admin'))
      .expect(200);
    expect(detail.body.events[0]).toMatchObject({ signatureOk: true, result: 'amount_mismatch' });

    await http()
      .post(`/admin/orders/${o.id}/resolve-review`)
      .set('Authorization', as('admin'))
      .send({ comment: 'Сверили, платёж вернули' })
      .expect(200);
    expect((await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } })).needsReview).toBe(
      false,
    );
  });

  it('«Оплачено»: admin confirms, the membership appears once, audit is written', async () => {
    const c = await client();
    const o = (await createOrder(c, w.types.p8.id).expect(201)).body;
    const body = { comment: 'Нашли платёж в Kaspi Pay' };
    await http()
      .post(`/admin/orders/${o.id}/confirm`)
      .set('Authorization', c.auth)
      .send(body)
      .expect(403);
    await http()
      .post(`/admin/orders/${o.id}/confirm`)
      .set('Authorization', as('trainer'))
      .send(body)
      .expect(403);
    await http()
      .post(`/admin/orders/${o.id}/confirm`)
      .set('Authorization', as('admin'))
      .send({ comment: '' })
      .expect(400);
    const res = await http()
      .post(`/admin/orders/${o.id}/confirm`)
      .set('Authorization', as('admin'))
      .send(body)
      .expect(200);
    expect(res.body).toMatchObject({ status: 'paid', membership: { visitsLeft: 8 } });
    const again = await http()
      .post(`/admin/orders/${o.id}/confirm`)
      .set('Authorization', as('admin'))
      .send(body)
      .expect(409);
    expect(again.body.code).toBe('ORDER_NOT_PAYABLE');
    expect(await membershipsOf(o.id)).toBe(1);
    const audit = await t.prisma.auditLog.findFirst({
      where: { entityId: o.id, action: 'confirm_payment' },
    });
    expect(audit?.reason).toBe(body.comment);
  });
});

describe('refund', () => {
  async function paidOrder() {
    const c = await client();
    const o = (await createOrder(c, w.types.p8.id).expect(201)).body;
    await webhook(paid(o)).expect(200);
    const m = await t.prisma.membership.findFirstOrThrow({ where: { orderId: o.id } });
    return { c, o, m };
  }

  it('is owner-only', async () => {
    const { o } = await paidOrder();
    await http()
      .post(`/admin/orders/${o.id}/refund`)
      .set('Authorization', as('admin'))
      .send({ comment: 'Переезд' })
      .expect(403);
  });

  it('cancels future bookings, closes the membership with `refund` and keeps the ledger whole', async () => {
    const { c, o, m } = await paidOrder();
    const s1 = await w.session(2 * DAY);
    const s2 = await w.session(3 * DAY);
    const bookings = t.get(BookingsService);
    await bookings.book({ userId: c.user.id, sessionId: s1.id, source: 'app', actorId: c.user.id });
    await bookings.book({ userId: c.user.id, sessionId: s2.id, source: 'app', actorId: c.user.id });

    const res = await http()
      .post(`/admin/orders/${o.id}/refund`)
      .set('Authorization', as('owner'))
      .send({ amountKzt: 20000, comment: 'Переезд в другой город' })
      .expect(200);
    expect(res.body).toMatchObject({
      manualRefund: false,
      cancelledBookings: 2,
      order: { status: 'refunded', refundedAmountKzt: 20000 },
    });
    const after = await t.prisma.membership.findUniqueOrThrow({ where: { id: m.id } });
    expect(after).toMatchObject({ status: 'cancelled', visitsLeft: 0, reserved: 0 });
    const ops = await t.prisma.membershipLedger.findMany({
      where: { membershipId: m.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(ops.at(-1)).toMatchObject({ op: 'refund', deltaVisits: -8 });
    expect(await t.prisma.booking.count({ where: { membershipId: m.id, status: 'booked' } })).toBe(
      0,
    );
    await expectBalancesMatchLedger(t.prisma);
    const push = await t.prisma.notification.findFirst({
      where: { userId: c.user.id, type: 'payment_refunded' },
    });
    expect(push?.body).toContain('20');

    const twice = await http()
      .post(`/admin/orders/${o.id}/refund`)
      .set('Authorization', as('owner'))
      .send({ comment: 'Ещё раз' })
      .expect(409);
    expect(twice.body.code).toBe('ORDER_NOT_REFUNDABLE');
  });

  it('refuses more than was paid', async () => {
    const { o } = await paidOrder();
    await http()
      .post(`/admin/orders/${o.id}/refund`)
      .set('Authorization', as('owner'))
      .send({ amountKzt: 30001, comment: 'Ошибка' })
      .expect(422);
  });

  it('a studio cash sale is refunded by hand', async () => {
    const c = await client();
    const sale = await http()
      .post('/admin/sales')
      .set('Authorization', as('admin'))
      .send({ userId: c.user.id, typeId: w.types.p1.id, method: 'cash' })
      .expect(201);
    const res = await http()
      .post(`/admin/orders/${sale.body.order.id}/refund`)
      .set('Authorization', as('owner'))
      .send({ comment: 'Не подошло время' })
      .expect(200);
    expect(res.body.manualRefund).toBe(true);
    // confirming a studio sale makes no sense
    await http()
      .post(`/admin/orders/${sale.body.order.id}/confirm`)
      .set('Authorization', as('admin'))
      .send({ comment: 'Проверка' })
      .expect(409);
  });
});

describe('providers and configuration', () => {
  it('manual Kaspi uses the link of the type, then the studio link, else refuses', async () => {
    const p = new ManualKaspiProvider();
    const order = { id: 'x', number: 'E-1', amountKzt: 100, expiresAt: new Date() };
    expect(p.confirmsAutomatically).toBe(false);
    expect(
      (
        await p.createPayment({
          ...order,
          typeKaspiPayUrl: 'https://pay.kaspi.kz/pay/a',
          fallbackKaspiPayUrl: 'https://pay.kaspi.kz/pay/b',
        })
      ).paymentUrl,
    ).toBe('https://pay.kaspi.kz/pay/a');
    expect(
      (await p.createPayment({ ...order, fallbackKaspiPayUrl: 'https://pay.kaspi.kz/pay/b' }))
        .paymentUrl,
    ).toBe('https://pay.kaspi.kz/pay/b');
    await expect(p.createPayment(order)).rejects.toMatchObject({
      code: 'PAYMENT_PROVIDER_NOT_CONFIGURED',
    });
    expect(await p.refund()).toEqual({ ok: true, manual: true });
  });

  it('Kaspi direct and integrator are stubs until their documentation arrives', () => {
    for (const p of [new KaspiDirectProvider(), new KaspiIntegratorProvider()]) {
      expect(() => p.createPayment()).toThrow(
        expect.objectContaining({ code: 'PAYMENT_PROVIDER_NOT_CONFIGURED' }),
      );
      expect(() => p.refund()).toThrow(
        expect.objectContaining({ code: 'PAYMENT_PROVIDER_NOT_CONFIGURED' }),
      );
    }
  });

  it('env refuses the mock in production and the Kaspi stubs anywhere', () => {
    const base = testEnv();
    expect(() => loadEnv({ ...base, NODE_ENV: 'production', PAYMENT_PROVIDER: 'mock' })).toThrow(
      /PAYMENT_PROVIDER/,
    );
    expect(() =>
      loadEnv({
        ...base,
        NODE_ENV: 'production',
        PAYMENT_PROVIDER: 'mock',
        PAYMENT_ALLOW_MOCK_IN_PRODUCTION: 'true',
      }),
    ).not.toThrow();
    expect(() =>
      loadEnv({ ...base, NODE_ENV: 'production', PAYMENT_PROVIDER: 'kaspi_manual' }),
    ).not.toThrow();
    expect(() => loadEnv({ ...base, PAYMENT_PROVIDER: 'kaspi_direct' })).toThrow(/documentation/);
    expect(() => loadEnv({ ...base, PAYMENT_PROVIDER: 'kaspi_integrator' })).toThrow(
      /documentation/,
    );
  });

  it('owner sets the Kaspi Pay links: in settings (nullable) and on a membership type', async () => {
    const url = 'https://pay.kaspi.kz/pay/elastica';
    try {
      const set = await http()
        .patch('/settings')
        .set('Authorization', as('owner'))
        .send({ kaspi_manual_url: url })
        .expect(200);
      expect(set.body.kaspi_manual_url).toBe(url);
      const cleared = await http()
        .patch('/settings')
        .set('Authorization', as('owner'))
        .send({ kaspi_manual_url: null })
        .expect(200);
      expect(cleared.body.kaspi_manual_url).toBeNull();
    } finally {
      await t.prisma.setting.deleteMany({ where: { key: 'kaspi_manual_url', branchId: null } });
    }
    const type = await http()
      .patch(`/admin/membership-types/${w.types.p1.id}`)
      .set('Authorization', as('owner'))
      .send({ kaspiPayUrl: `${url}-1` })
      .expect(200);
    expect(type.body.kaspiPayUrl).toBe(`${url}-1`);
    await http()
      .patch(`/admin/membership-types/${w.types.p1.id}`)
      .set('Authorization', as('owner'))
      .send({ kaspiPayUrl: 'not a url' })
      .expect(400);
  });

  it('settle() is safe to call directly many times', async () => {
    const c = await client();
    const o = (await createOrder(c, w.types.p1.id).expect(201)).body;
    const orders = t.get(OrdersService);
    const results = await Promise.all(
      Array.from({ length: 5 }, () => orders.settle(o.id, { source: 'poll' })),
    );
    expect(results.filter((r) => r === 'paid')).toHaveLength(1);
    expect(await membershipsOf(o.id)).toBe(1);
  });
});
