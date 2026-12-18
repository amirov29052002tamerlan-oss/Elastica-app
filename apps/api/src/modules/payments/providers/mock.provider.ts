import { createHmac, timingSafeEqual } from 'node:crypto';
import type {
  CreatedPayment,
  ParsedWebhook,
  PaymentOrder,
  PaymentProvider,
  RefundOutcome,
  RemoteStatus,
  WebhookRequest,
} from './payment-provider.js';

export const MOCK_SIGNATURE_HEADER = 'x-mock-signature';

/** Body of a mock webhook. Shaped by us: the real Kaspi format is unknown until its docs arrive. */
export interface MockWebhookBody {
  orderNumber: string;
  providerPaymentId: string;
  amountKzt: number;
  status: 'paid' | 'failed';
}

export const hmacHex = (secret: string, data: string | Buffer) =>
  createHmac('sha256', secret).update(data).digest('hex');

export function safeEqualHex(a: string, b: string) {
  const x = Buffer.from(a, 'hex');
  const y = Buffer.from(b, 'hex');
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

/**
 * Development provider. The payment URL opens a page of this API with «Оплатить» and
 * «Отклонить»; the button sends a webhook signed with HMAC-SHA256 through the same code path
 * as a real provider's webhook. Refused in production (see env.ts).
 */
export class MockProvider implements PaymentProvider {
  readonly kind = 'mock' as const;
  readonly confirmsAutomatically = true;

  constructor(
    private readonly secret: string,
    private readonly publicApiUrl: string,
  ) {}

  /** Signature of the payment page link: only the app that created the order can open it. */
  pageSig(orderId: string) {
    return hmacHex(this.secret, `page:${orderId}`);
  }

  pageSigOk(orderId: string, sig: unknown) {
    return (
      typeof sig === 'string' && /^[0-9a-f]+$/.test(sig) && safeEqualHex(this.pageSig(orderId), sig)
    );
  }

  /** Signed webhook body, as a payment system would send it. */
  signWebhook(body: MockWebhookBody) {
    const raw = JSON.stringify(body);
    return { raw, signature: hmacHex(this.secret, raw) };
  }

  async createPayment(order: PaymentOrder): Promise<CreatedPayment> {
    const base = this.publicApiUrl.replace(/\/$/, '');
    return {
      paymentUrl: `${base}/payments/mock/${order.id}?sig=${this.pageSig(order.id)}`,
      providerPaymentId: `mock_${order.id}`,
    };
  }

  async parseWebhook(req: WebhookRequest): Promise<ParsedWebhook> {
    const header = req.headers[MOCK_SIGNATURE_HEADER];
    const sig = typeof header === 'string' ? header : '';
    const signatureOk =
      /^[0-9a-f]{64}$/.test(sig) && safeEqualHex(hmacHex(this.secret, req.rawBody), sig);
    const b = (req.body ?? {}) as Partial<MockWebhookBody>;
    return {
      signatureOk,
      orderNumber: typeof b.orderNumber === 'string' ? b.orderNumber : undefined,
      providerPaymentId: typeof b.providerPaymentId === 'string' ? b.providerPaymentId : undefined,
      amountKzt: Number.isInteger(b.amountKzt) ? b.amountKzt : undefined,
      outcome: b.status === 'paid' ? 'paid' : b.status === 'failed' ? 'failed' : 'unknown',
    };
  }

  async getStatus(): Promise<RemoteStatus> {
    return 'unknown'; // the mock keeps no state of its own: the webhook is the only source
  }

  async refund(): Promise<RefundOutcome> {
    return { ok: true, manual: false };
  }
}
