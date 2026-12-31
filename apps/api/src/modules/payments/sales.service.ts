import { randomInt } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { StudioSale } from '@elastica/shared';
import { Clock } from '../../common/clock.js';
import { isUniqueViolation, lockUser, type Tx } from '../../common/db/tx.js';
import { AppException } from '../../common/errors/app-exception.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { fullName, toOrderDto } from '../clients/clients-admin.service.js';
import { MembershipsService, toMembershipDto } from '../memberships/memberships.service.js';

/** Short number a person can read out: E-123456. */
export const orderNumber = () => `E-${randomInt(100_000, 1_000_000)}`;

/** Creates an order with a free short number, retrying on the rare collision. */
export async function createOrderWithNumber<T>(create: (number: string) => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await create(orderNumber());
    } catch (err) {
      const target = String((err as { meta?: { target?: unknown } }).meta?.target ?? '');
      if (i < 5 && isUniqueViolation(err) && !target.includes('idempotency')) continue;
      throw err;
    }
  }
}

/**
 * Sale at the front desk (cash, Kaspi QR on the counter, card terminal): a paid order and the
 * membership with its `purchase` ledger row, in one transaction. The price comes from the
 * catalog only. The Idempotency-Key is stored on the order, so a repeated tap returns the
 * same sale instead of a second membership.
 */
@Injectable()
export class SalesService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(MembershipsService) private readonly memberships: MembershipsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async sell(input: StudioSale, actorId: string, idempotencyKey?: string) {
    const key = idempotencyKey ? `sale:${actorId}:${idempotencyKey}` : null;
    if (key) {
      const done = await this.findByKey(key);
      if (done) return done;
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        await lockUser(tx, input.userId);
        const user = await tx.user.findUnique({ where: { id: input.userId } });
        if (!user || user.deletedAt) {
          throw new AppException('NOT_FOUND', 'Client not found', HttpStatus.NOT_FOUND);
        }
        const type = await tx.membershipType.findUnique({ where: { id: input.typeId } });
        if (!type || type.isArchived) {
          throw new AppException('NOT_FOUND', 'Membership type not on sale', HttpStatus.NOT_FOUND);
        }
        if (
          input.branchId &&
          !(await tx.branch.findUnique({ where: { id: input.branchId }, select: { id: true } }))
        ) {
          throw new AppException('NOT_FOUND', 'Branch not found', HttpStatus.NOT_FOUND);
        }
        const now = this.clock.now();
        const order = await createOrderWithNumber((number) =>
          tx.order.create({
            data: {
              number,
              userId: user.id,
              membershipTypeId: type.id,
              amountKzt: type.priceKzt,
              status: 'paid',
              provider: input.method,
              expiresAt: now,
              paidAt: now,
              soldById: actorId,
              branchId: input.branchId ?? null,
              idempotencyKey: key,
            },
          }),
        );
        await this.memberships.issue(tx, {
          userId: user.id,
          typeId: type.id,
          orderId: order.id,
          actorId,
          at: now,
        });
        await this.audit.log(
          {
            actorId,
            entity: 'order',
            entityId: order.id,
            action: 'studio_sale',
            after: {
              number: order.number,
              typeId: type.id,
              amountKzt: type.priceKzt,
              method: input.method,
            },
            reason: input.comment ?? null,
          },
          tx,
        );
        return this.toResult(tx, order.id);
      });
    } catch (err) {
      // a parallel request with the same key won the race: return its sale
      if (key && isUniqueViolation(err)) {
        const done = await this.findByKey(key);
        if (done) return done;
      }
      throw err;
    }
  }

  private async findByKey(key: string) {
    const o = await this.prisma.order.findUnique({ where: { idempotencyKey: key } });
    return o ? this.toResult(this.prisma, o.id) : null;
  }

  private async toResult(tx: Tx, orderId: string) {
    const o = await tx.order.findUniqueOrThrow({
      where: { id: orderId },
      include: {
        membershipType: { select: { nameRu: true } },
        membership: {
          include: { type: { include: { classTypes: { select: { classTypeId: true } } } } },
        },
      },
    });
    const seller = o.soldById
      ? await tx.user.findUnique({
          where: { id: o.soldById },
          select: { firstName: true, lastName: true },
        })
      : null;
    return { order: toOrderDto(o, fullName(seller)), membership: toMembershipDto(o.membership!) };
  }
}
