import { notConfigured, type PaymentProvider } from './payment-provider.js';

// TODO(stage 5, CLAUDE.md «Оплата через Kaspi.kz»): the payment link / deeplink format, the
// webhook fields and how to verify them (signature or IP list), status and refund calls are
// given by a Kaspi manager after the partnership application
// (https://guide.kaspi.kz/partner/ru/payments/providers/general/q5229) or by the chosen
// integrator. Do not guess them. Until then these providers refuse every call and env.ts
// refuses to start the API with them.

/** Direct Kaspi integration. Needs: API docs, merchant id, keys, webhook verification method. */
export class KaspiDirectProvider implements PaymentProvider {
  readonly kind = 'kaspi_direct' as const;
  readonly confirmsAutomatically = true;
  createPayment(): never {
    throw notConfigured('Kaspi direct integration');
  }
  parseWebhook(): never {
    throw notConfigured('Kaspi direct integration');
  }
  getStatus(): never {
    throw notConfigured('Kaspi direct integration');
  }
  refund(): never {
    throw notConfigured('Kaspi direct integration');
  }
}

/** Kaspi Pay invoice integrator. Needs: which service, its API docs and keys. */
export class KaspiIntegratorProvider implements PaymentProvider {
  readonly kind = 'kaspi_integrator' as const;
  readonly confirmsAutomatically = true;
  createPayment(): never {
    throw notConfigured('Kaspi Pay integrator');
  }
  parseWebhook(): never {
    throw notConfigured('Kaspi Pay integrator');
  }
  getStatus(): never {
    throw notConfigured('Kaspi Pay integrator');
  }
  refund(): never {
    throw notConfigured('Kaspi Pay integrator');
  }
}
