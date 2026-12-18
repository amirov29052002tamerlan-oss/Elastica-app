import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  type AdminMembershipType,
  type MembershipTypeInput,
  type MembershipTypePatch,
  pricePerVisit,
} from '@elastica/shared';
import type { Prisma } from '../../generated/prisma/client.js';
import { lockUser } from '../../common/db/tx.js';
import { AppException } from '../../common/errors/app-exception.js';
import { DAY } from '../../common/time/studio-time.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { LedgerService } from './ledger.service.js';
import { MembershipsService, toMembershipDto, typeInclude } from './memberships.service.js';

const notFound = () => new AppException('NOT_FOUND', 'Membership not found', HttpStatus.NOT_FOUND);

type TypeRow = Prisma.MembershipTypeGetPayload<{
  include: {
    classTypes: { select: { classTypeId: true } };
    _count: { select: { memberships: true } };
  };
}>;

function toAdminType(t: TypeRow): AdminMembershipType {
  return {
    id: t.id,
    nameRu: t.nameRu,
    nameKk: t.nameKk,
    descriptionRu: t.descriptionRu,
    descriptionKk: t.descriptionKk,
    visitsCount: t.visitsCount,
    validityDays: t.validityDays,
    priceKzt: t.priceKzt,
    maxPerDay: t.maxPerDay,
    maxPerWeek: t.maxPerWeek,
    freezeDaysAllowed: t.freezeDaysAllowed,
    activation: t.activation,
    isOnlineSale: t.isOnlineSale,
    kaspiPayUrl: t.kaspiPayUrl,
    isTrial: t.isTrial,
    badge: t.badge,
    classTypeIds: t.classTypes.map((c) => c.classTypeId),
    sort: t.sort,
    isArchived: t.isArchived,
    pricePerVisitKzt: pricePerVisit(t.priceKzt, t.visitsCount),
    soldCount: t._count.memberships,
  };
}

const adminTypeInclude = {
  classTypes: { select: { classTypeId: true } },
  _count: { select: { memberships: true } },
} as const;

/**
 * Front-desk actions on a client's membership (freeze for her, extend, cancel) and the
 * catalog of membership types. Every change goes to the audit log; balances only through
 * the ledger.
 */
@Injectable()
export class MembershipsAdminService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(MembershipsService) private readonly memberships: MembershipsService,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private async owner(membershipId: string) {
    const m = await this.prisma.membership.findUnique({ where: { id: membershipId } });
    if (!m) throw notFound();
    return m;
  }

  async freeze(membershipId: string, days: number, comment: string, actorId: string) {
    const m = await this.owner(membershipId);
    const dto = await this.memberships.freeze(m.userId, m.id, days, { actorId, comment });
    await this.audit.log({
      actorId,
      entity: 'membership',
      entityId: m.id,
      action: 'freeze',
      before: { expiresAt: m.expiresAt },
      after: { days, expiresAt: dto.expiresAt },
      reason: comment,
    });
    return dto;
  }

  async unfreeze(membershipId: string, comment: string, actorId: string) {
    const m = await this.owner(membershipId);
    const dto = await this.memberships.unfreeze(m.userId, m.id, actorId, comment);
    await this.audit.log({
      actorId,
      entity: 'membership',
      entityId: m.id,
      action: 'unfreeze',
      before: { expiresAt: m.expiresAt },
      after: { expiresAt: dto.expiresAt },
      reason: comment,
    });
    return dto;
  }

  /** Moves the expiry `days` later (`extend` in the ledger), e.g. after an illness. */
  async extend(membershipId: string, days: number, comment: string, actorId: string) {
    const m0 = await this.owner(membershipId);
    return this.prisma.$transaction(async (tx) => {
      await lockUser(tx, m0.userId);
      const m = await tx.membership.findUniqueOrThrow({ where: { id: membershipId } });
      if ((m.status !== 'active' && m.status !== 'frozen') || !m.expiresAt) {
        throw new AppException(
          'MEMBERSHIP_INVALID',
          'Only an active or frozen membership can be extended',
          HttpStatus.UNPROCESSABLE_ENTITY,
          { status: m.status },
        );
      }
      const expiresAt = new Date(m.expiresAt.getTime() + days * DAY);
      await tx.membership.update({ where: { id: m.id }, data: { expiresAt } });
      await this.ledger.apply(tx, m.id, 'extend', { deltaDays: days, actorId, comment });
      await this.audit.log(
        {
          actorId,
          entity: 'membership',
          entityId: m.id,
          action: 'extend',
          before: { expiresAt: m.expiresAt },
          after: { expiresAt, days },
          reason: comment,
        },
        tx,
      );
      return toMembershipDto(
        await tx.membership.findUniqueOrThrow({ where: { id: m.id }, include: typeInclude }),
      );
    });
  }

  /**
   * Owner cancels a membership: remaining visits are written off (`cancel` in the ledger).
   * Refused while it holds future bookings: they are cancelled first. Money back is stage 5.
   */
  async cancel(membershipId: string, comment: string, actorId: string) {
    const m0 = await this.owner(membershipId);
    return this.prisma.$transaction(async (tx) => {
      await lockUser(tx, m0.userId);
      const m = await tx.membership.findUniqueOrThrow({ where: { id: membershipId } });
      if (m.status === 'cancelled' || m.status === 'expired') {
        throw new AppException(
          'MEMBERSHIP_INVALID',
          'Membership is already closed',
          HttpStatus.UNPROCESSABLE_ENTITY,
          { status: m.status },
        );
      }
      const booked = await tx.booking.findMany({
        where: { membershipId: m.id, status: 'booked' },
        select: { id: true },
      });
      if (booked.length) {
        throw new AppException(
          'CONFLICT',
          'Cancel the bookings of this membership first',
          HttpStatus.CONFLICT,
          { bookingIds: booked.map((b) => b.id) },
        );
      }
      await tx.membership.update({
        where: { id: m.id },
        data: { status: 'cancelled', frozenFrom: null, frozenUntil: null },
      });
      await this.ledger.apply(tx, m.id, 'cancel', {
        deltaVisits: m.visitsTotal === null ? 0 : -(m.visitsLeft ?? 0),
        actorId,
        comment,
      });
      await this.audit.log(
        {
          actorId,
          entity: 'membership',
          entityId: m.id,
          action: 'cancel',
          before: { status: m.status, visitsLeft: m.visitsLeft },
          reason: comment,
        },
        tx,
      );
      return toMembershipDto(
        await tx.membership.findUniqueOrThrow({ where: { id: m.id }, include: typeInclude }),
      );
    });
  }

  async forClient(userId: string) {
    return this.memberships.listMine(userId);
  }

  // ---------- catalog ----------

  async types(): Promise<AdminMembershipType[]> {
    const rows = await this.prisma.membershipType.findMany({
      include: adminTypeInclude,
      orderBy: [{ isArchived: 'asc' }, { sort: 'asc' }, { priceKzt: 'asc' }],
    });
    return rows.map(toAdminType);
  }

  async createType(input: MembershipTypeInput, actorId: string) {
    const last = await this.prisma.membershipType.aggregate({ _max: { sort: true } });
    const { classTypeIds, ...data } = input;
    const t = await this.prisma.membershipType.create({
      data: {
        ...data,
        sort: (last._max.sort ?? 0) + 10,
        classTypes: { create: classTypeIds.map((classTypeId) => ({ classTypeId })) },
      },
      include: adminTypeInclude,
    });
    await this.audit.log({
      actorId,
      entity: 'membership_type',
      entityId: t.id,
      action: 'create',
      after: input,
    });
    return toAdminType(t);
  }

  /**
   * Changes apply to future sales only: bought memberships keep their visits and expiry
   * (copied at purchase). Archiving hides the type from sale; bought ones keep working.
   */
  async updateType(id: string, patch: MembershipTypePatch, actorId: string) {
    const before = await this.prisma.membershipType.findUnique({
      where: { id },
      include: adminTypeInclude,
    });
    if (!before)
      throw new AppException('NOT_FOUND', 'Membership type not found', HttpStatus.NOT_FOUND);
    const { classTypeIds, ...data } = patch;
    const t = await this.prisma.$transaction(async (tx) => {
      if (classTypeIds) {
        await tx.membershipTypeClassType.deleteMany({ where: { membershipTypeId: id } });
        await tx.membershipTypeClassType.createMany({
          data: classTypeIds.map((classTypeId) => ({ membershipTypeId: id, classTypeId })),
        });
      }
      return tx.membershipType.update({ where: { id }, data, include: adminTypeInclude });
    });
    await this.audit.log({
      actorId,
      entity: 'membership_type',
      entityId: id,
      action: patch.isArchived === true ? 'archive' : 'update',
      before: toAdminType(before),
      after: patch,
    });
    return toAdminType(t);
  }

  /** Catalog order: the ids in the order to show; types not listed keep their place after. */
  async reorder(ids: string[], actorId: string) {
    await this.prisma.$transaction(
      ids.map((id, i) =>
        this.prisma.membershipType.update({ where: { id }, data: { sort: (i + 1) * 10 } }),
      ),
    );
    await this.audit.log({
      actorId,
      entity: 'membership_type',
      entityId: '*',
      action: 'reorder',
      after: { ids },
    });
    return this.types();
  }
}
