import {
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request } from 'express';
import type { Redis } from 'ioredis';
import { formatKzt } from '@elastica/shared';
import { Public } from '../../common/auth/auth-user.js';
import { AppException } from '../../common/errors/app-exception.js';
import { enforceRateLimit } from '../../common/rate-limit/rate-limit.js';
import { REDIS } from '../../common/redis/redis.module.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { MockProvider } from './providers/mock.provider.js';
import {
  ONLINE_PROVIDERS,
  type OnlineProviderKind,
  PAYMENT_PROVIDER,
  type PaymentProvider,
} from './providers/payment-provider.js';
import { WebhooksService } from './webhooks.service.js';

type RawRequest = Request & { rawBody?: Buffer };

const notFound = () => new AppException('NOT_FOUND', 'Not found', HttpStatus.NOT_FOUND);

/**
 * Called by payment systems, not by our apps: left out of OpenAPI and the generated clients.
 * Also serves the mock payment page in development.
 */
@ApiExcludeController()
@Controller('payments')
export class WebhooksController {
  constructor(
    @Inject(WebhooksService) private readonly webhooks: WebhooksService,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  /**
   * Answers 200 once the event is stored, whatever the checks said: a bad event is sorted out
   * in the admin, not by the provider retrying it.
   */
  @Public()
  @Post('webhook/:provider')
  @HttpCode(200)
  async webhook(@Param('provider') kind: string, @Req() req: RawRequest) {
    if (!(ONLINE_PROVIDERS as readonly string[]).includes(kind)) throw notFound();
    await enforceRateLimit(this.redis, `webhook:${req.ip}`, 300, 60);
    const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
    const { result } = await this.webhooks.handle(kind as OnlineProviderKind, {
      headers: req.headers,
      rawBody,
      body: req.body,
    });
    return { ok: true, result };
  }

  // ---------- mock payment page (PAYMENT_PROVIDER=mock only) ----------

  private async mockOrder(orderId: string, sig: unknown) {
    if (!(this.provider instanceof MockProvider)) throw notFound();
    if (!this.provider.pageSigOk(orderId, sig)) throw notFound();
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { membershipType: { select: { nameRu: true } } },
    });
    if (!order || order.provider !== 'mock') throw notFound();
    return { mock: this.provider, order };
  }

  @Public()
  @Get('mock/:orderId')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  async mockPage(@Param('orderId', ParseUUIDPipe) orderId: string, @Query('sig') sig: unknown) {
    const { order } = await this.mockOrder(orderId, sig);
    const action = (a: string) =>
      `/payments/mock/${order.id}/${a}?sig=${encodeURIComponent(String(sig))}`;
    const body =
      order.status === 'pending' || order.status === 'expired'
        ? `<p class="sum">${esc(formatKzt(order.amountKzt))}</p>
           <p>${esc(order.membershipType.nameRu)} · заказ ${esc(order.number)}</p>
           <form method="post" action="${action('pay')}"><button class="pay" type="submit">Оплатить</button></form>
           <form method="post" action="${action('decline')}"><button class="decline" type="submit">Отклонить</button></form>`
        : `<p>Заказ ${esc(order.number)}: ${esc(order.status)}</p>${backLink(order.id)}`;
    return page(body);
  }

  @Public()
  @Post('mock/:orderId/:action')
  @HttpCode(200)
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  async mockPay(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Param('action') action: string,
    @Query('sig') sig: unknown,
  ) {
    if (action !== 'pay' && action !== 'decline') throw notFound();
    const { mock, order } = await this.mockOrder(orderId, sig);
    // a real signed webhook through the same path as a payment system's one
    const { raw, signature } = mock.signWebhook({
      orderNumber: order.number,
      providerPaymentId: order.providerPaymentId ?? `mock_${order.id}`,
      amountKzt: order.amountKzt,
      status: action === 'pay' ? 'paid' : 'failed',
    });
    await this.webhooks.handle('mock', {
      headers: { 'x-mock-signature': signature },
      rawBody: Buffer.from(raw),
      body: JSON.parse(raw) as unknown,
    });
    const text = action === 'pay' ? 'Оплачено. Вернитесь в приложение.' : 'Оплата отклонена.';
    return page(`<p class="sum">${text}</p>${backLink(order.id)}`);
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const backLink = (orderId: string) =>
  `<p><a class="back" href="elastica://order/${esc(orderId)}">Вернуться в Elastica</a></p>`;

const page = (body: string) => `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Тестовая оплата</title>
<style>
body{font-family:system-ui,sans-serif;background:#faf7f4;color:#2b2522;margin:0;padding:32px 20px;text-align:center}
.card{max-width:420px;margin:0 auto;background:#fff;border-radius:20px;padding:28px 20px;box-shadow:0 2px 12px #0001}
.tag{display:inline-block;background:#fde68a;border-radius:8px;padding:4px 10px;font-size:13px}
.sum{font-size:28px;font-weight:600;margin:16px 0 8px}
button{width:100%;height:52px;border:0;border-radius:14px;font-size:17px;margin-top:12px;cursor:pointer}
.pay{background:#f14635;color:#fff}.decline{background:#eee;color:#2b2522}
.back{color:#b4535b}
</style></head>
<body><div class="card"><span class="tag">Тестовая оплата: деньги не списываются</span>${body}</div></body></html>`;
