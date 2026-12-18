import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../common/errors/app-exception.js';

/** Online providers a client pays through. Studio sales (cash, card, Kaspi QR) never get here. */
export const ONLINE_PROVIDERS = [
  'mock',
  'kaspi_manual',
  'kaspi_direct',
  'kaspi_integrator',
] as const;
export type OnlineProviderKind = (typeof ONLINE_PROVIDERS)[number];

export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');
export const PAYMENT_PROVIDERS_BY_KIND = Symbol('PAYMENT_PROVIDERS_BY_KIND');

export interface PaymentOrder {
  id: string;
  number: string;
  amountKzt: number;
  expiresAt: Date;
  /** Kaspi Pay link of the membership type (manual mode). */
  typeKaspiPayUrl?: string | null;
  /** settings.kaspi_manual_url (manual mode). */
  fallbackKaspiPayUrl?: string | null;
}

export interface CreatedPayment {
  paymentUrl: string;
  providerPaymentId: string | null;
}

/** An incoming webhook as the HTTP layer received it. */
export interface WebhookRequest {
  headers: Record<string, string | string[] | undefined>;
  rawBody: Buffer;
  body: unknown;
}

export interface ParsedWebhook {
  signatureOk: boolean;
  orderNumber?: string;
  providerPaymentId?: string;
  amountKzt?: number;
  outcome: 'paid' | 'failed' | 'unknown';
}

export type RemoteStatus = 'pending' | 'paid' | 'failed' | 'unknown';

export interface RefundOutcome {
  ok: boolean;
  /** The provider cannot move money itself: staff returns it by hand. */
  manual: boolean;
}

/**
 * One interface for every way to take money online (CLAUDE.md, «Оплата через Kaspi.kz»).
 * Business rules (amounts, statuses, memberships) stay in OrdersService; a provider only
 * talks to the payment system.
 */
export interface PaymentProvider {
  readonly kind: OnlineProviderKind;
  /** False when a person confirms each payment (no webhook): manual Kaspi Pay link. */
  readonly confirmsAutomatically: boolean;
  createPayment(order: PaymentOrder): Promise<CreatedPayment>;
  parseWebhook(req: WebhookRequest): Promise<ParsedWebhook>;
  getStatus(providerPaymentId: string): Promise<RemoteStatus>;
  refund(providerPaymentId: string | null, amountKzt: number): Promise<RefundOutcome>;
}

export const notConfigured = (what: string) =>
  new AppException(
    'PAYMENT_PROVIDER_NOT_CONFIGURED',
    `${what} is not available yet`,
    HttpStatus.SERVICE_UNAVAILABLE,
  );
