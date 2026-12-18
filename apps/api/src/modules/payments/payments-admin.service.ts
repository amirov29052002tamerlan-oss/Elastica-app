import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type {
  AdminOrderDetailDto,
  AdminOrderDto,
  AdminOrdersQuery,
  RefundOrder,
  ReviewReason,
} from '@elastica/shared';
import type { Prisma } from '../../generated/prisma/client.js';
import { Clock } from '../../common/clock.js';
import { lockUser, type Tx } from '../../common/db/tx.js';
import { AppException } from '../../common/errors/app-exception.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { BookingsService } from '../bookings/bookings.service.js';
import { fullName } from '../clients/clients-admin.service.js';
import { LedgerService } from '../memberships/ledger.service.js';
import { NotificationsService, type Notice } from '../notifications/notifications.service.js';
import { lockOrder, OrdersService } from './orders.service.js';
import {
  type OnlineProviderKind,
  PAYMENT_PROVIDERS_BY_KIND,
  type PaymentProvider,
} from './providers/payment-provider.js';

const adminInclude = {
  membershipType: { select: { nameRu: true, nameKk: true } },
  user: { select: { firstName: true, lastName: true, phone: true } },
} satisfies Prisma.OrderInclude;
type AdminOrderRow = Prisma.OrderGetPayload<{ include: typeof adminInclude }>;

/** Orders that can still be confirmed by hand: not paid yet, not refunded. */
const CONFIRMABLE = new Set(['pending', 'expired', 'failed']);

/**
 * «Оплаты» in the admin: every order (online and at the front desk), manual confirmation of a
 * Kaspi Pay payment, clearing review flags and refunds (owner only).
 */
@Injectable()
export class PaymentsAdminService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(OrdersService) private readonly orders: OrdersService,
    @Inject(BookingsService) private readonly bookings: BookingsService,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(PAYMENT_PROVIDERS_BY_KIND)
    private readonly providers: Map<OnlineProviderKind, PaymentProvider>,
  ) {}

  async list(q: AdminOrdersQuery): Promise<{ items: AdminOrderDto[]; total: number }> {
    const where: Prisma.OrderWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.provider ? { provider: q.provider } : {}),
      ...(q.needsReview !== undefined ? { needsReview: q.needsReview } : {}),
    };
    const term = q.q?.trim();
    if (term) {
      const digits = term.replace(/\D/g, '');
      where.OR = [
        { number: { contains: term.toUpperCase() } },
        { user: { firstName: { contains: term, mode: 'insensitive' } } },
        { user: { lastName: { contains: term, mode: 'insensitive' } } },
        ...(digits.length >= 4
          ? [{ user: { phone: { contains: digits.startsWith('8') ? digits.slice(1) : digits } } }]
          : []),
      ];
    }
    const [rows, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        include: adminInclude,
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.order.count({ where }),
    ]);
    const sellers = await this.names(rows.map((r) => r.soldById));
    return { items: rows.map((r) => toAdminOrderDto(r, sellers)), total };
  }

  async reviewCount() {
    return { count: await this.prisma.order.count({ where: { needsReview: true } }) };
  }

  async detail(id: string): Promise<AdminOrderDetailDto> {
    const o = await this.prisma.order.findUnique({
      where: { id },
      include: {
        ...adminInclude,
        membership: {
          select: { id: true, status: true, visitsTotal: true, visitsLeft: true },
        },
        events: { orderBy: { receivedAt: 'desc' }, take: 50 },
      },
    });
    if (!o) throw new AppException('NOT_FOUND', 'Order not found', HttpStatus.NOT_FOUND);
    const sellers = await this.names([o.soldById]);
    return {
      ...toAdminOrderDto(o, sellers),
      paymentUrl: o.paymentUrl,
      providerPaymentId: o.providerPaymentId,
      membership: o.membership,
      events: o.events.map((e) => ({
        id: e.id,
        provider: e.provider,
        receivedAt: e.receivedAt.toISOString(),
        signatureOk: e.signatureOk,
        result: e.result,
        rawPayload: e.rawPayload,
      })),
    };
  }

  /** «Оплачено»: an administrator saw the payment in Kaspi Pay. Same settling as a webhook. */
  async confirm(id: string, comment: string, actorId: string): Promise<AdminOrderDetailDto> {
    const o = await this.prisma.order.findUnique({ where: { id } });
    if (!o) throw new AppException('NOT_FOUND', 'Order not found', HttpStatus.NOT_FOUND);
    if (!CONFIRMABLE.has(o.status) || o.soldById) {
      throw new AppException(
        'ORDER_NOT_PAYABLE',
        'Order is already paid or refunded',
        HttpStatus.CONFLICT,
        { status: o.status },
      );
    }
    const result = await this.orders.settle(id, { source: 'admin', actorId, comment });
    if (result === 'duplicate' || result === 'refunded') {
      throw new AppException('ORDER_NOT_PAYABLE', 'Order is already paid', HttpStatus.CONFLICT);
    }
    return this.detail(id);
  }

  /** The administrator has looked at a flagged order. */
  async resolveReview(id: string, comment: string, actorId: string) {
    await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, id);
      const o = await tx.order.findUnique({ where: { id } });
      if (!o) throw new AppException('NOT_FOUND', 'Order not found', HttpStatus.NOT_FOUND);
      if (!o.needsReview) return;
      await tx.order.update({ where: { id }, data: { needsReview: false } });
      await this.audit.log(
        {
          actorId,
          entity: 'order',
          entityId: id,
          action: 'resolve_review',
          before: { reviewReason: o.reviewReason },
          reason: comment,
        },
        tx,
      );
    });
    return this.detail(id);
  }

  /**
   * Refund (owner): future bookings of the membership are cancelled without burning a visit,
   * the membership is closed with a `refund` row writing off what is left, and the order becomes
   * `refunded`. Online providers send the money back themselves; for Kaspi Pay links, cash, card
   * and Kaspi QR at the desk the owner returns it by hand (`manualRefund`).
   */
  async refund(id: string, input: RefundOrder, actorId: string) {
    const o0 = await this.prisma.order.findUnique({
      where: { id },
      include: { membership: true },
    });
    if (!o0) throw new AppException('NOT_FOUND', 'Order not found', HttpStatus.NOT_FOUND);
    if (o0.status !== 'paid') {
      throw new AppException(
        'ORDER_NOT_REFUNDABLE',
        'Only a paid order can be refunded',
        HttpStatus.CONFLICT,
        { status: o0.status },
      );
    }
    const amount = input.amountKzt ?? o0.amountKzt;
    if (amount > o0.amountKzt) {
      throw new AppException(
        'VALIDATION_FAILED',
        'Refund is more than the order amount',
        HttpStatus.UNPROCESSABLE_ENTITY,
        { maxKzt: o0.amountKzt },
      );
    }

    // free the seats first: each cancellation runs through the booking rules (waitlist, seats)
    let cancelledBookings = 0;
    if (o0.membership) {
      const booked = await this.prisma.booking.findMany({
        where: { membershipId: o0.membership.id, status: 'booked' },
        select: { id: true },
      });
      for (const b of booked) {
        await this.bookings.cancel(b.id, { id: actorId, staff: true }, { reason: 'refund' });
        cancelledBookings++;
      }
    }

    const provider = this.providers.get(o0.provider as OnlineProviderKind);
    let manualRefund = true;
    if (provider) {
      const r = await provider.refund(o0.providerPaymentId, amount);
      if (!r.ok) {
        throw new AppException(
          'PAYMENT_FAILED',
          'Provider refused the refund',
          HttpStatus.BAD_GATEWAY,
        );
      }
      manualRefund = r.manual;
    }

    const notices: Notice[] = [];
    await this.prisma.$transaction(async (tx) => {
      await lockUser(tx, o0.userId);
      await lockOrder(tx, id);
      const o = await tx.order.findUniqueOrThrow({
        where: { id },
        include: { membership: true, membershipType: true },
      });
      if (o.status !== 'paid') {
        throw new AppException('ORDER_NOT_REFUNDABLE', 'Order changed', HttpStatus.CONFLICT, {
          status: o.status,
        });
      }
      const m = o.membership;
      if (m && m.status !== 'cancelled' && m.status !== 'expired') {
        await this.closeMembership(tx, m, actorId, input.comment);
      }
      await tx.order.update({
        where: { id },
        data: {
          status: 'refunded',
          refundedAmountKzt: amount,
          refundedAt: this.clock.now(),
          refundedById: actorId,
        },
      });
      await this.audit.log(
        {
          actorId,
          entity: 'order',
          entityId: id,
          action: 'refund',
          before: { status: 'paid', membershipStatus: m?.status ?? null },
          after: { status: 'refunded', amountKzt: amount, manualRefund, cancelledBookings },
          reason: input.comment,
        },
        tx,
      );
      notices.push({
        userId: o.userId,
        type: 'payment_refunded',
        params: {
          type_ru: o.membershipType.nameRu,
          type_kk: o.membershipType.nameKk,
          amount_ru: OrdersService.money(amount, 'ru'),
          amount_kk: OrdersService.money(amount, 'kk'),
        },
        data: { orderId: o.id },
      });
    });
    await this.notifications.send(notices);
    const order = await this.prisma.order.findUniqueOrThrow({
      where: { id },
      include: adminInclude,
    });
    const sellers = await this.names([order.soldById]);
    return { order: toAdminOrderDto(order, sellers), manualRefund, cancelledBookings };
  }

  private async closeMembership(
    tx: Tx,
    m: { id: string; visitsTotal: number | null; visitsLeft: number | null; status: string },
    actorId: string,
    comment: string,
  ) {
    const left = await tx.membership.findUniqueOrThrow({ where: { id: m.id } });
    if (left.reserved > 0) {
      // a booking slipped in between the cancellations above and this transaction
      throw new AppException('CONFLICT', 'Membership has active bookings', HttpStatus.CONFLICT);
    }
    await tx.membership.update({
      where: { id: m.id },
      data: { status: 'cancelled', frozenFrom: null, frozenUntil: null },
    });
    await this.ledger.apply(tx, m.id, 'refund', {
      deltaVisits: left.visitsTotal === null ? 0 : -(left.visitsLeft ?? 0),
      actorId,
      comment,
    });
  }

  private async names(ids: Array<string | null>) {
    const list = [...new Set(ids.filter((x): x is string => !!x))];
    if (!list.length) return new Map<string, string | null>();
    const users = await this.prisma.user.findMany({
      where: { id: { in: list } },
      select: { id: true, firstName: true, lastName: true },
    });
    return new Map(users.map((u) => [u.id, fullName(u)]));
  }
}

export function toAdminOrderDto(
  o: AdminOrderRow,
  sellers: Map<string, string | null>,
): AdminOrderDto {
  return {
    id: o.id,
    number: o.number,
    membershipTypeName: o.membershipType.nameRu,
    amountKzt: o.amountKzt,
    status: o.status,
    provider: o.provider,
    paidAt: o.paidAt?.toISOString() ?? null,
    soldByName: o.soldById ? (sellers.get(o.soldById) ?? null) : null,
    createdAt: o.createdAt.toISOString(),
    userId: o.userId,
    clientName: fullName(o.user) ?? '—',
    clientPhone: o.user.phone ?? '—',
    expiresAt: o.expiresAt.toISOString(),
    paidLate: o.paidLate,
    needsReview: o.needsReview,
    reviewReason: (o.reviewReason as ReviewReason | null) ?? null,
    cancelReason: o.cancelReason,
    refundedAmountKzt: o.refundedAmountKzt,
    refundedAt: o.refundedAt?.toISOString() ?? null,
  };
}
