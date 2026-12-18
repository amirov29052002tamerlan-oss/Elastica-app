import { z } from 'zod';
import { ORDER_STATUSES, PAYMENT_PROVIDERS } from '../enums.js';
import { orderSchema, pageQuerySchema } from './admin.js';
import { membershipSchema } from './api.js';
import { uuidSchema } from './common.js';

// Online payments (stage 5, CLAUDE.md «Оплата через Kaspi.kz»): orders of the client app,
// webhooks and the «Оплаты» section of the admin.

const isoDateTime = z.iso.datetime({ offset: true });
const reason = z.string().trim().min(3).max(500);

/** Why an order waits for a person to look at it. */
export const REVIEW_REASONS = ['paid_late', 'amount_mismatch', 'provider_error'] as const;
export type ReviewReason = (typeof REVIEW_REASONS)[number];

/**
 * A client asks to buy a membership type. Strict: the amount always comes from the catalog
 * on the server, so a body carrying a price is refused instead of silently ignored.
 */
export const createOrderSchema = z.strictObject({ typeId: uuidSchema }).meta({ id: 'CreateOrder' });
export type CreateOrder = z.infer<typeof createOrderSchema>;

export const clientOrderSchema = z
  .object({
    id: uuidSchema,
    number: z.string(),
    status: z.enum(ORDER_STATUSES),
    amountKzt: z.number().int(),
    typeId: uuidSchema,
    typeNameRu: z.string(),
    typeNameKk: z.string(),
    provider: z.enum(PAYMENT_PROVIDERS),
    /** Where to pay: Kaspi (app or browser) or the mock page. Null for studio sales. */
    paymentUrl: z.string().nullable(),
    /** True when the studio confirms the payment by hand (manual Kaspi mode). */
    manual: z.boolean(),
    expiresAt: isoDateTime,
    paidAt: isoDateTime.nullable(),
    refundedAmountKzt: z.number().int().nullable(),
    createdAt: isoDateTime,
    /** The membership bought with this order, once paid. */
    membership: membershipSchema.nullable(),
  })
  .meta({ id: 'ClientOrder' });
export type ClientOrderDto = z.infer<typeof clientOrderSchema>;

export const adminOrderSchema = orderSchema
  .extend({
    userId: uuidSchema,
    clientName: z.string(),
    clientPhone: z.string(),
    expiresAt: isoDateTime,
    paidLate: z.boolean(),
    needsReview: z.boolean(),
    reviewReason: z.enum(REVIEW_REASONS).nullable(),
    cancelReason: z.string().nullable(),
    refundedAmountKzt: z.number().int().nullable(),
    refundedAt: isoDateTime.nullable(),
  })
  .meta({ id: 'AdminOrder' });
export type AdminOrderDto = z.infer<typeof adminOrderSchema>;

export const paymentEventSchema = z
  .object({
    id: uuidSchema,
    provider: z.enum(PAYMENT_PROVIDERS),
    receivedAt: isoDateTime,
    signatureOk: z.boolean(),
    /** What the server did with it: paid, duplicate, bad_signature, amount_mismatch… */
    result: z.string().nullable(),
    rawPayload: z.unknown(),
  })
  .meta({ id: 'PaymentEvent' });

export const adminOrderDetailSchema = adminOrderSchema
  .extend({
    paymentUrl: z.string().nullable(),
    providerPaymentId: z.string().nullable(),
    membership: z
      .object({
        id: uuidSchema,
        status: z.string(),
        visitsTotal: z.number().int().nullable(),
        visitsLeft: z.number().int().nullable(),
      })
      .nullable(),
    events: z.array(paymentEventSchema),
  })
  .meta({ id: 'AdminOrderDetail' });
export type AdminOrderDetailDto = z.infer<typeof adminOrderDetailSchema>;

export const adminOrdersQuerySchema = pageQuerySchema.extend({
  status: z.enum(ORDER_STATUSES).optional(),
  provider: z.enum(PAYMENT_PROVIDERS).optional(),
  needsReview: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  /** Order number, client phone or name. */
  q: z.string().trim().max(80).optional(),
});
export type AdminOrdersQuery = z.infer<typeof adminOrdersQuerySchema>;

export const adminOrdersPageSchema = z
  .object({ items: z.array(adminOrderSchema), total: z.number().int() })
  .meta({ id: 'AdminOrdersPage' });

export const reviewCountSchema = z
  .object({ count: z.number().int() })
  .meta({ id: 'OrdersReviewCount' });

export const confirmOrderSchema = z.object({ comment: reason }).meta({ id: 'ConfirmOrder' });

export const refundOrderSchema = z
  .object({
    /** Less than the paid amount for a partial refund; the whole amount when left out. */
    amountKzt: z.number().int().min(1).optional(),
    comment: reason,
  })
  .meta({ id: 'RefundOrder' });
export type RefundOrder = z.infer<typeof refundOrderSchema>;

export const refundResultSchema = z
  .object({
    order: adminOrderSchema,
    /** The provider cannot send money back by itself: return it in Kaspi Pay / cash by hand. */
    manualRefund: z.boolean(),
    cancelledBookings: z.number().int(),
  })
  .meta({ id: 'RefundResult' });
