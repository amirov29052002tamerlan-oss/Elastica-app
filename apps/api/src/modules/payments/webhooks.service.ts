import { Inject, Injectable, Logger } from '@nestjs/common';
import type { PaymentProviderKind } from '@elastica/shared';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { OrdersService } from './orders.service.js';
import {
  type OnlineProviderKind,
  PAYMENT_PROVIDERS_BY_KIND,
  type ParsedWebhook,
  type PaymentProvider,
  type WebhookRequest,
} from './providers/payment-provider.js';

/**
 * Incoming payment webhooks. The raw event is stored in payment_events first, always (also
 * with a bad signature or for an unknown order), so every dispute can be traced. Only then is
 * it checked and the order settled. Repeated webhooks change nothing.
 */
@Injectable()
export class WebhooksService {
  private readonly logger = new Logger(WebhooksService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(OrdersService) private readonly orders: OrdersService,
    @Inject(PAYMENT_PROVIDERS_BY_KIND)
    private readonly providers: Map<OnlineProviderKind, PaymentProvider>,
  ) {}

  async handle(kind: OnlineProviderKind, req: WebhookRequest): Promise<{ result: string }> {
    const provider = this.providers.get(kind);
    let parsed: ParsedWebhook = { signatureOk: false, outcome: 'unknown' };
    let result: string;
    if (!provider) {
      result = 'inactive_provider';
    } else {
      try {
        parsed = await provider.parseWebhook(req);
        result = parsed.signatureOk ? 'received' : 'bad_signature';
      } catch (err) {
        result = 'parse_error';
        this.logger.warn(`webhook ${kind} not parsed: ${(err as Error).message}`);
      }
    }

    const order = parsed.signatureOk ? await this.findOrder(kind, parsed) : null;
    if (parsed.signatureOk && !order) result = 'unknown_order';
    const event = await this.prisma.paymentEvent.create({
      data: {
        orderId: order?.id ?? null,
        provider: kind as PaymentProviderKind,
        rawPayload: rawPayload(req),
        signatureOk: parsed.signatureOk,
        result,
      },
    });
    if (!order) return { result };

    if (parsed.outcome === 'paid') {
      result = await this.orders.settle(order.id, {
        source: 'webhook',
        amountKzt: parsed.amountKzt,
      });
    } else if (parsed.outcome === 'failed') {
      await this.orders.markFailed(order.id, 'provider_failed');
      result = 'failed';
    } else {
      result = 'ignored';
    }
    await this.prisma.paymentEvent.update({ where: { id: event.id }, data: { result } });
    return { result };
  }

  private async findOrder(kind: OnlineProviderKind, p: ParsedWebhook) {
    if (p.providerPaymentId) {
      const o = await this.prisma.order.findFirst({
        where: { provider: kind, providerPaymentId: p.providerPaymentId },
      });
      if (o) return o;
    }
    if (p.orderNumber) {
      const o = await this.prisma.order.findUnique({ where: { number: p.orderNumber } });
      if (o && o.provider === kind) return o;
    }
    return null;
  }
}

/** The body as received: JSON when it parses, the text otherwise. Capped to keep rows small. */
function rawPayload(req: WebhookRequest): Prisma.InputJsonValue {
  const text = req.rawBody.subarray(0, 64 * 1024).toString('utf8');
  try {
    return JSON.parse(text) as Prisma.InputJsonValue;
  } catch {
    return { text };
  }
}
