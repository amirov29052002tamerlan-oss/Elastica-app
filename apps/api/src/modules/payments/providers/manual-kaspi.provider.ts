import {
  type CreatedPayment,
  notConfigured,
  type ParsedWebhook,
  type PaymentOrder,
  type PaymentProvider,
  type RefundOutcome,
  type RemoteStatus,
} from './payment-provider.js';

/**
 * Start without an integration: the client pays by a static Kaspi Pay link (one per membership
 * type with its price, or the studio's common link) and writes the order number in the payment
 * comment. There is no webhook: an administrator checks Kaspi Pay and presses «Оплачено».
 * Money back is returned by hand in Kaspi Pay.
 */
export class ManualKaspiProvider implements PaymentProvider {
  readonly kind = 'kaspi_manual' as const;
  readonly confirmsAutomatically = false;

  async createPayment(order: PaymentOrder): Promise<CreatedPayment> {
    const url = order.typeKaspiPayUrl ?? order.fallbackKaspiPayUrl;
    if (!url) throw notConfigured('Kaspi Pay link (settings.kaspi_manual_url)');
    return { paymentUrl: url, providerPaymentId: null };
  }

  async parseWebhook(): Promise<ParsedWebhook> {
    return { signatureOk: false, outcome: 'unknown' }; // nobody is supposed to call us
  }

  async getStatus(): Promise<RemoteStatus> {
    return 'unknown';
  }

  async refund(): Promise<RefundOutcome> {
    return { ok: true, manual: true };
  }
}
