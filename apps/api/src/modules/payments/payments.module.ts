import { Global, Module } from '@nestjs/common';
import { ENV, type Env } from '../../config/env.js';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';
import { PaymentsAdminController } from './payments-admin.controller.js';
import { PaymentsAdminService } from './payments-admin.service.js';
import { KaspiDirectProvider, KaspiIntegratorProvider } from './providers/kaspi-stubs.provider.js';
import { ManualKaspiProvider } from './providers/manual-kaspi.provider.js';
import { MockProvider } from './providers/mock.provider.js';
import {
  type OnlineProviderKind,
  PAYMENT_PROVIDER,
  PAYMENT_PROVIDERS_BY_KIND,
  type PaymentProvider,
} from './providers/payment-provider.js';
import { SalesController } from './sales.controller.js';
import { SalesService } from './sales.service.js';
import { WebhooksController } from './webhooks.controller.js';
import { WebhooksService } from './webhooks.service.js';

/**
 * Every provider, by kind. Only the one named by PAYMENT_PROVIDER takes new orders; the others
 * stay reachable so that refunds and late webhooks of older orders still work. The mock is left
 * out in production.
 */
export function buildProviders(env: Env): Map<OnlineProviderKind, PaymentProvider> {
  const list: PaymentProvider[] = [
    new ManualKaspiProvider(),
    new KaspiDirectProvider(),
    new KaspiIntegratorProvider(),
  ];
  if (env.NODE_ENV !== 'production' || env.PAYMENT_PROVIDER === 'mock') {
    list.push(new MockProvider(env.MOCK_PAYMENT_SECRET, env.PUBLIC_API_URL));
  }
  return new Map(list.map((p) => [p.kind, p]));
}

// Stage 4: sales at the front desk. Stage 5: online orders, webhooks, refunds.
@Global()
@Module({
  controllers: [SalesController, OrdersController, WebhooksController, PaymentsAdminController],
  providers: [
    SalesService,
    OrdersService,
    WebhooksService,
    PaymentsAdminService,
    { provide: PAYMENT_PROVIDERS_BY_KIND, inject: [ENV], useFactory: buildProviders },
    {
      provide: PAYMENT_PROVIDER,
      inject: [ENV, PAYMENT_PROVIDERS_BY_KIND],
      useFactory: (env: Env, all: Map<OnlineProviderKind, PaymentProvider>) =>
        all.get(env.PAYMENT_PROVIDER)!,
    },
  ],
  exports: [OrdersService],
})
export class PaymentsModule {}
