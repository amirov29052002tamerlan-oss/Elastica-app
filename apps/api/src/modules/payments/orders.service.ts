import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { type ClientOrderDto, formatKzt, type ReviewReason } from '@elastica/shared';
import type { Prisma } from '../../generated/prisma/client.js';
import { Clock } from '../../common/clock.js';
import { isUniqueViolation, lockUser, type Tx } from '../../common/db/tx.js';
import { AppException } from '../../common/errors/app-exception.js';
import { enforceRateLimit } from '../../common/rate-limit/rate-limit.js';
import { REDIS } from '../../common/redis/redis.module.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import {
  MembershipsService,
  toMembershipDto,
  typeInclude,
} from '../memberships/memberships.service.js';
import type { Notice } from '../notifications/notifications.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { createOrderWithNumber } from './sales.service.js';
import {
  ONLINE_PROVIDERS,
  PAYMENT_PROVIDER,
  type PaymentProvider,
} from './providers/payment-provider.js';

const MIN = 60_000;
/** POST /orders per client per hour. */
const ORDERS_PER_HOUR = 10;
/** A pending order asks the provider for its status at most this often. */
const POLL_PROVIDER_SEC = 10;

const clientInclude = {
  membershipType: { select: { nameRu: true, nameKk: true } },
  membership: { include: typeInclude },
} satisfies Prisma.OrderInclude;
type ClientOrderRow = Prisma.OrderGetPayload<{ include: typeof clientInclude }>;

/** What settle() did: shown in payment_events.result and to the admin. */
export type SettleResult = 'paid' | 'paid_late' | 'duplicate' | 'amount_mismatch' | 'refunded';

export function toClientOrderDto(o: ClientOrderRow, manual: boolean): ClientOrderDto {
  return {
    id: o.id,
    number: o.number,
    status: o.status,
    amountKzt: o.amountKzt,
    typeId: o.membershipTypeId,
    typeNameRu: o.membershipType.nameRu,
    typeNameKk: o.membershipType.nameKk,
    provider: o.provider,
    paymentUrl: o.paymentUrl,
    manual,
    expiresAt: o.expiresAt.toISOString(),
    paidAt: o.paidAt?.toISOString() ?? null,
    refundedAmountKzt: o.refundedAmountKzt,
    createdAt: o.createdAt.toISOString(),
    membership: o.membership ? toMembershipDto(o.membership) : null,
  };
}

/** Row lock on an order: every status change of an order goes through it. */
export async function lockOrder(tx: Tx, orderId: string) {
  await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
}

/**
 * Online orders of the client app (CLAUDE.md, «Оплата через Kaspi.kz»): create an order with the
 * catalog price, hand out the provider's payment link, and settle the order when the payment is
 * confirmed (webhook, status poll or an administrator), creating the membership in the same
 * transaction. Settling twice never creates a second membership.
 */
@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(MembershipsService) private readonly memberships: MembershipsService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
  ) {}

  private isManual(provider: string) {
    return provider === 'kaspi_manual';
  }

  private dto(o: ClientOrderRow) {
    return toClientOrderDto(o, this.isManual(o.provider));
  }

  private load(tx: Tx, id: string) {
    return tx.order.findUniqueOrThrow({ where: { id }, include: clientInclude });
  }

  // ---------- client ----------

  async create(userId: string, typeId: string, idempotencyKey?: string): Promise<ClientOrderDto> {
    const key = idempotencyKey ? `order:${userId}:${idempotencyKey}` : null;
    if (key) {
      const done = await this.prisma.order.findUnique({
        where: { idempotencyKey: key },
        include: clientInclude,
      });
      if (done) return this.dto(done);
    }
    await enforceRateLimit(this.redis, `orders:${userId}`, ORDERS_PER_HOUR, 3600);

    const s = await this.settings.get();
    if (!s.online_sale_enabled) {
      throw new AppException(
        'ONLINE_SALE_DISABLED',
        'Buying in the app is off',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    const now = this.clock.now();
    let created: { id: string; reused: boolean };
    try {
      created = await this.prisma.$transaction(async (tx) => {
        await lockUser(tx, userId);
        const user = await tx.user.findUnique({ where: { id: userId } });
        if (!user || user.deletedAt) {
          throw new AppException('NOT_FOUND', 'User not found', HttpStatus.NOT_FOUND);
        }
        if (user.isBlocked) {
          throw new AppException('ACCOUNT_BLOCKED', 'Account is blocked', HttpStatus.FORBIDDEN);
        }
        const type = await tx.membershipType.findUnique({ where: { id: typeId } });
        if (!type || type.isArchived || !type.isOnlineSale) {
          throw new AppException(
            'TYPE_NOT_ON_SALE',
            'Membership type is not sold online',
            HttpStatus.UNPROCESSABLE_ENTITY,
          );
        }
        if (type.isTrial && s.trial_once_per_client) {
          const hadTrial = await tx.membership.count({
            where: { userId, type: { isTrial: true } },
          });
          if (hadTrial) {
            throw new AppException(
              'TRIAL_ALREADY_USED',
              'A trial can be bought once',
              HttpStatus.UNPROCESSABLE_ENTITY,
            );
          }
        }
        // one open order per type: a second «Купить» returns the order already waiting for payment
        const open = await tx.order.findFirst({
          where: {
            userId,
            membershipTypeId: type.id,
            status: 'pending',
            provider: this.provider.kind,
            expiresAt: { gt: now },
            paymentUrl: { not: null },
          },
          orderBy: { createdAt: 'desc' },
        });
        if (open) return { id: open.id, reused: true };
        const order = await createOrderWithNumber((number) =>
          tx.order.create({
            data: {
              number,
              userId,
              membershipTypeId: type.id,
              amountKzt: type.priceKzt, // only ever from the catalog
              status: 'pending',
              provider: this.provider.kind,
              expiresAt: new Date(now.getTime() + s.order_ttl_minutes * MIN),
              idempotencyKey: key,
            },
          }),
        );
        return { id: order.id, reused: false };
      });
    } catch (err) {
      if (key && isUniqueViolation(err)) {
        const done = await this.prisma.order.findUnique({
          where: { idempotencyKey: key },
          include: clientInclude,
        });
        if (done) return this.dto(done);
      }
      throw err;
    }
    if (created.reused) return this.dto(await this.load(this.prisma, created.id));

    // the provider is called outside the transaction: a slow payment system must not hold locks
    const order = await this.prisma.order.findUniqueOrThrow({
      where: { id: created.id },
      include: { membershipType: true },
    });
    try {
      const payment = await this.provider.createPayment({
        id: order.id,
        number: order.number,
        amountKzt: order.amountKzt,
        expiresAt: order.expiresAt,
        typeKaspiPayUrl: order.membershipType.kaspiPayUrl,
        fallbackKaspiPayUrl: s.kaspi_manual_url,
      });
      await this.prisma.order.update({
        where: { id: order.id },
        data: { paymentUrl: payment.paymentUrl, providerPaymentId: payment.providerPaymentId },
      });
    } catch (err) {
      await this.prisma.order.update({
        where: { id: order.id },
        data: { status: 'failed', cancelReason: 'provider_error' },
      });
      throw err;
    }
    return this.dto(await this.load(this.prisma, order.id));
  }

  async get(userId: string, orderId: string): Promise<ClientOrderDto> {
    const o = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!o || o.userId !== userId) {
      throw new AppException('NOT_FOUND', 'Order not found', HttpStatus.NOT_FOUND);
    }
    if (o.status === 'pending' && o.providerPaymentId) await this.pollProvider(o);
    return this.dto(await this.load(this.prisma, orderId));
  }

  /** Webhook lost? Ask the provider, at most every POLL_PROVIDER_SEC per order. */
  private async pollProvider(o: {
    id: string;
    provider: string;
    providerPaymentId: string | null;
  }) {
    if (o.provider !== this.provider.kind || !this.provider.confirmsAutomatically) return;
    const ok = await this.redis.set(`order-poll:${o.id}`, '1', 'EX', POLL_PROVIDER_SEC, 'NX');
    if (ok !== 'OK') return;
    try {
      const status = await this.provider.getStatus(o.providerPaymentId!);
      if (status === 'paid') await this.settle(o.id, { source: 'poll' });
      else if (status === 'failed') await this.markFailed(o.id, 'provider_failed');
    } catch (err) {
      this.logger.warn(`status poll of order ${o.id} failed: ${(err as Error).message}`);
    }
  }

  /** «Передумала»: a pending order stops waiting. A payment that still arrives is settled. */
  async cancel(userId: string, orderId: string): Promise<ClientOrderDto> {
    const o = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!o || o.userId !== userId) {
      throw new AppException('NOT_FOUND', 'Order not found', HttpStatus.NOT_FOUND);
    }
    await this.markFailed(orderId, 'cancelled_by_client');
    return this.dto(await this.load(this.prisma, orderId));
  }

  /** Payment history for the profile: online orders and sales in the studio. */
  async mine(userId: string): Promise<ClientOrderDto[]> {
    const rows = await this.prisma.order.findMany({
      where: { userId },
      include: clientInclude,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map((o) => this.dto(o));
  }

  // ---------- settling ----------

  /**
   * Marks the order paid and issues the membership (`purchase` in the ledger) in one
   * transaction, under the user's lock and the order's row lock. Safe to call any number of
   * times, in parallel too: only the first call creates a membership.
   */
  async settle(
    orderId: string,
    opts: {
      source: 'webhook' | 'poll' | 'admin';
      amountKzt?: number;
      actorId?: string | null;
      comment?: string;
    },
  ): Promise<SettleResult> {
    const o0 = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!o0) throw new AppException('NOT_FOUND', 'Order not found', HttpStatus.NOT_FOUND);
    const notices: Notice[] = [];
    const result = await this.prisma.$transaction(async (tx): Promise<SettleResult> => {
      await lockUser(tx, o0.userId); // same lock order as bookings: user, then the row
      await lockOrder(tx, orderId);
      const o = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
        include: { membershipType: true },
      });
      if (o.status === 'paid') return 'duplicate';
      if (o.status === 'refunded') return 'refunded';
      if (opts.amountKzt !== undefined && opts.amountKzt !== o.amountKzt) {
        await this.flag(tx, o.id, 'amount_mismatch');
        return 'amount_mismatch';
      }
      const now = this.clock.now();
      const late = o.status !== 'pending' || now > o.expiresAt;
      await tx.order.update({
        where: { id: o.id },
        data: {
          status: 'paid',
          paidAt: now,
          paidLate: late,
          ...(late ? { needsReview: true, reviewReason: 'paid_late' satisfies ReviewReason } : {}),
          confirmedById: opts.source === 'admin' ? (opts.actorId ?? null) : null,
        },
      });
      const m = await this.memberships.issue(tx, {
        userId: o.userId,
        typeId: o.membershipTypeId,
        orderId: o.id,
        actorId: opts.actorId ?? null,
        at: now,
      });
      if (opts.source === 'admin' && opts.actorId) {
        await this.audit.log(
          {
            actorId: opts.actorId,
            entity: 'order',
            entityId: o.id,
            action: 'confirm_payment',
            before: { status: o.status },
            after: { status: 'paid', number: o.number, amountKzt: o.amountKzt, membershipId: m.id },
            reason: opts.comment ?? null,
          },
          tx,
        );
      }
      notices.push({
        userId: o.userId,
        type: 'payment_paid',
        params: { type_ru: o.membershipType.nameRu, type_kk: o.membershipType.nameKk },
        data: { orderId: o.id, membershipId: m.id },
      });
      return late ? 'paid_late' : 'paid';
    });
    await this.notifications.send(notices);
    return result;
  }

  /** A pending order that will not be paid: declined by the provider or by the client. */
  async markFailed(orderId: string, reason: string) {
    await this.prisma.order.updateMany({
      where: { id: orderId, status: 'pending' },
      data: { status: 'failed', cancelReason: reason },
    });
  }

  private async flag(tx: Tx, orderId: string, reason: ReviewReason) {
    await tx.order.update({
      where: { id: orderId },
      data: { needsReview: true, reviewReason: reason },
    });
  }

  /** Background job: pending orders past their time become `expired`. */
  async expireDue(now = this.clock.now()) {
    const { count } = await this.prisma.order.updateMany({
      where: { status: 'pending', expiresAt: { lte: now } },
      data: { status: 'expired' },
    });
    return count;
  }

  /** Price as people read it, for pushes and admin texts. */
  static money(amount: number, locale: 'ru' | 'kk' = 'ru') {
    return formatKzt(amount, locale);
  }
}

export const isOnlineProvider = (p: string) => (ONLINE_PROVIDERS as readonly string[]).includes(p);
