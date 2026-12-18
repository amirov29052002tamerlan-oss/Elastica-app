import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { type MembershipDto, pricePerVisit } from '@elastica/shared';
import type { Prisma } from '../../generated/prisma/client.js';
import { Clock } from '../../common/clock.js';
import type { Tx } from '../../common/db/tx.js';
import { lockUser } from '../../common/db/tx.js';
import { AppException } from '../../common/errors/app-exception.js';
import {
  DAY,
  studioDayRange,
  studioDaysBetween,
  studioMidnight,
  studioWeekRange,
} from '../../common/time/studio-time.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { type Notice, NotificationsService } from '../notifications/notifications.service.js';
import { SettingsService } from '../settings/settings.service.js';
import {
  byPreference,
  type CandidateMembership,
  checkEligibility,
  type Ineligible,
} from './eligibility.js';
import { LedgerService } from './ledger.service.js';

export const typeInclude = {
  type: { include: { classTypes: { select: { classTypeId: true } } } },
} as const satisfies Prisma.MembershipInclude;

type MembershipRow = Prisma.MembershipGetPayload<{ include: typeof typeInclude }>;

export function toMembershipDto(m: MembershipRow): MembershipDto {
  return {
    id: m.id,
    typeId: m.typeId,
    nameRu: m.type.nameRu,
    nameKk: m.type.nameKk,
    visitsTotal: m.visitsTotal,
    visitsLeft: m.visitsLeft,
    reserved: m.reserved,
    available: m.visitsTotal === null ? null : Math.max(0, (m.visitsLeft ?? 0) - m.reserved),
    startsAt: m.startsAt?.toISOString() ?? null,
    expiresAt: m.expiresAt?.toISOString() ?? null,
    status: m.status,
    frozenFrom: m.frozenFrom?.toISOString() ?? null,
    frozenUntil: m.frozenUntil?.toISOString() ?? null,
    freezeDaysUsed: m.freezeDaysUsed,
    freezeDaysAllowed: m.type.freezeDaysAllowed,
    classTypeIds: m.type.classTypes.map((c) => c.classTypeId),
  };
}

export interface PickResult {
  membership: CandidateMembership | null;
  /** Why the closest candidate did not fit, for a precise error. */
  reason: Ineligible | 'none';
}

@Injectable()
export class MembershipsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  // ---------- picking a membership for a booking ----------

  /**
   * The membership a booking would use: fitting the class type and date, with a free visit,
   * within day/week limits; the one expiring first wins. With `lock`, candidate rows are locked
   * (FOR UPDATE) so parallel bookings cannot spend the same visit twice.
   */
  async pickForSession(
    tx: Tx,
    userId: string,
    session: { classTypeId: string; startsAt: Date },
    timeZone: string,
    opts: { lock?: boolean } = {},
  ): Promise<PickResult> {
    if (opts.lock) {
      await tx.$queryRaw`
        SELECT id FROM memberships
        WHERE user_id = ${userId}::uuid AND status IN ('active', 'pending_activation')
        ORDER BY id FOR UPDATE`;
    }
    // frozen ones are read too, only to explain why they do not fit
    const rows = await tx.membership.findMany({
      where: { userId, status: { in: ['active', 'pending_activation', 'frozen'] } },
      include: typeInclude,
    });
    const candidates: CandidateMembership[] = rows.map((m) => ({
      id: m.id,
      status: m.status,
      visitsTotal: m.visitsTotal,
      visitsLeft: m.visitsLeft,
      reserved: m.reserved,
      startsAt: m.startsAt,
      expiresAt: m.expiresAt,
      createdAt: m.createdAt,
      classTypeIds: m.type.classTypes.map((c) => c.classTypeId),
      maxPerDay: m.type.maxPerDay,
      maxPerWeek: m.type.maxPerWeek,
    }));
    candidates.sort(byPreference);

    let reason: PickResult['reason'] = 'none';
    for (const c of candidates) {
      const usage = { usedToday: 0, usedThisWeek: 0 };
      if (c.maxPerDay !== null || c.maxPerWeek !== null) {
        const [d0, d1] = studioDayRange(session.startsAt, timeZone);
        const [w0, w1] = studioWeekRange(session.startsAt, timeZone);
        const active = { in: ['booked', 'attended'] as Array<'booked' | 'attended'> };
        usage.usedToday = await tx.booking.count({
          where: { membershipId: c.id, status: active, session: { startsAt: { gte: d0, lt: d1 } } },
        });
        usage.usedThisWeek = await tx.booking.count({
          where: { membershipId: c.id, status: active, session: { startsAt: { gte: w0, lt: w1 } } },
        });
      }
      const why = checkEligibility(c, session, usage);
      if (!why) return { membership: c, reason: 'none' };
      if (why !== 'class_type' || reason === 'none') reason = why;
    }
    return { membership: null, reason };
  }

  // ---------- lifecycle ----------

  /**
   * Creates a bought membership with its `purchase` ledger row. Used by payments (stage 5)
   * and sales in the studio (stage 4).
   */
  async issue(
    tx: Tx,
    input: {
      userId: string;
      typeId: string;
      orderId?: string | null;
      actorId?: string | null;
      at?: Date;
    },
  ) {
    const at = input.at ?? this.clock.now();
    const s = await this.settings.get(null, tx);
    const type = await tx.membershipType.findUniqueOrThrow({ where: { id: input.typeId } });
    const onPurchase = type.activation === 'on_purchase';
    const m = await tx.membership.create({
      data: {
        userId: input.userId,
        typeId: type.id,
        visitsTotal: type.visitsCount,
        // balance starts at zero and comes from the `purchase` ledger row below
        visitsLeft: type.visitsCount === null ? null : 0,
        reserved: 0,
        status: onPurchase ? 'active' : 'pending_activation',
        startsAt: onPurchase ? at : null,
        expiresAt: onPurchase ? studioMidnight(at, type.validityDays, s.timezone) : null,
        activateBy: onPurchase ? null : new Date(at.getTime() + s.auto_activate_days * DAY),
        orderId: input.orderId ?? null,
      },
    });
    await this.ledger.apply(tx, m.id, 'purchase', {
      deltaVisits: type.visitsCount ?? 0,
      actorId: input.actorId ?? null,
    });
    return tx.membership.findUniqueOrThrow({ where: { id: m.id }, include: typeInclude });
  }

  /** Starts the validity period of a membership bought with activation on first visit. */
  async activate(tx: Tx, membershipId: string, at: Date, actorId: string | null) {
    const s = await this.settings.get(null, tx);
    const m = await tx.membership.findUniqueOrThrow({
      where: { id: membershipId },
      include: { type: true },
    });
    if (m.status !== 'pending_activation') return m;
    const updated = await tx.membership.update({
      where: { id: m.id },
      data: {
        status: 'active',
        startsAt: at,
        expiresAt: studioMidnight(at, m.type.validityDays, s.timezone),
        activateBy: null,
      },
    });
    await this.ledger.apply(tx, m.id, 'activate', { actorId });
    return updated;
  }

  // ---------- client actions ----------

  async listMine(userId: string) {
    const rows = await this.prisma.membership.findMany({
      where: { userId },
      include: typeInclude,
      orderBy: [{ createdAt: 'desc' }],
    });
    return rows.map(toMembershipDto);
  }

  async history(userId: string, membershipId: string, isStaff = false) {
    const m = await this.prisma.membership.findUnique({ where: { id: membershipId } });
    if (!m || (!isStaff && m.userId !== userId)) {
      throw new AppException('NOT_FOUND', 'Membership not found', HttpStatus.NOT_FOUND);
    }
    const rows = await this.prisma.membershipLedger.findMany({
      where: { membershipId },
      orderBy: { createdAt: 'desc' },
      include: { booking: { include: { session: { include: { classType: true } } } } },
    });
    return rows.map((r) => ({
      id: r.id,
      op: r.op,
      deltaVisits: r.deltaVisits,
      deltaReserved: r.deltaReserved,
      deltaDays: r.deltaDays,
      bookingId: r.bookingId,
      comment: r.comment,
      createdAt: r.createdAt.toISOString(),
      session: r.booking
        ? {
            startsAt: r.booking.session.startsAt.toISOString(),
            classTypeNameRu: r.booking.session.classType.nameRu,
            classTypeNameKk: r.booking.session.classType.nameKk,
          }
        : null,
    }));
  }

  /**
   * Client freezes her membership for `days` from today. The expiry moves by the same number
   * of days. Refused while she has bookings on this membership during the freeze: the app
   * offers to cancel them first (they are within free cancellation only if far enough ahead).
   */
  async freeze(
    userId: string,
    membershipId: string,
    days: number,
    by: { actorId?: string; comment?: string } = {},
  ) {
    const now = this.clock.now();
    const s = await this.settings.get();
    return this.prisma.$transaction(async (tx) => {
      await lockUser(tx, userId);
      const m = await tx.membership.findUnique({
        where: { id: membershipId },
        include: typeInclude,
      });
      if (!m || m.userId !== userId) {
        throw new AppException('NOT_FOUND', 'Membership not found', HttpStatus.NOT_FOUND);
      }
      if (m.status !== 'active' || !m.expiresAt || m.type.freezeDaysAllowed === 0) {
        throw new AppException(
          'FREEZE_NOT_ALLOWED',
          'Only an active membership with freeze days can be frozen',
        );
      }
      if (m.freezeDaysUsed + days > m.type.freezeDaysAllowed) {
        throw new AppException(
          'FREEZE_LIMIT_EXCEEDED',
          'Not enough freeze days',
          HttpStatus.UNPROCESSABLE_ENTITY,
          {
            daysLeft: m.type.freezeDaysAllowed - m.freezeDaysUsed,
          },
        );
      }
      const until = studioMidnight(now, days, s.timezone);
      const clashing = await tx.booking.findMany({
        where: {
          membershipId: m.id,
          status: 'booked',
          session: { startsAt: { gte: now, lt: until } },
        },
        select: { id: true, sessionId: true },
      });
      if (clashing.length) {
        throw new AppException(
          'FREEZE_HAS_BOOKINGS',
          'Cancel bookings in the freeze period first',
          HttpStatus.CONFLICT,
          {
            bookingIds: clashing.map((b) => b.id),
          },
        );
      }
      await tx.membership.update({
        where: { id: m.id },
        data: {
          status: 'frozen',
          frozenFrom: now,
          frozenUntil: until,
          freezeDaysUsed: m.freezeDaysUsed + days,
          expiresAt: new Date(m.expiresAt.getTime() + days * DAY),
        },
      });
      await this.ledger.apply(tx, m.id, 'freeze', {
        deltaDays: days,
        actorId: by.actorId ?? userId,
        comment: by.comment ?? null,
      });
      return toMembershipDto(
        await tx.membership.findUniqueOrThrow({ where: { id: m.id }, include: typeInclude }),
      );
    });
  }

  /** Early unfreeze: unused days go back to the freeze allowance and come off the expiry. */
  async unfreeze(
    userId: string,
    membershipId: string,
    actorId: string | null = userId,
    comment?: string,
  ) {
    const now = this.clock.now();
    const s = await this.settings.get();
    return this.prisma.$transaction(async (tx) => {
      await lockUser(tx, userId);
      const m = await tx.membership.findUnique({ where: { id: membershipId } });
      if (!m || m.userId !== userId) {
        throw new AppException('NOT_FOUND', 'Membership not found', HttpStatus.NOT_FOUND);
      }
      if (m.status !== 'frozen' || !m.frozenFrom || !m.frozenUntil || !m.expiresAt) {
        throw new AppException('FREEZE_NOT_ALLOWED', 'Membership is not frozen');
      }
      const total = studioDaysBetween(m.frozenFrom, m.frozenUntil, s.timezone);
      const used = Math.min(total, studioDaysBetween(m.frozenFrom, now, s.timezone));
      const unused = Math.max(0, total - used);
      await tx.membership.update({
        where: { id: m.id },
        data: {
          status: 'active',
          frozenFrom: null,
          frozenUntil: null,
          freezeDaysUsed: m.freezeDaysUsed - unused,
          expiresAt: new Date(m.expiresAt.getTime() - unused * DAY),
        },
      });
      await this.ledger.apply(tx, m.id, 'unfreeze', {
        deltaDays: -unused,
        actorId,
        comment: comment ?? null,
      });
      return toMembershipDto(
        await tx.membership.findUniqueOrThrow({ where: { id: m.id }, include: typeInclude }),
      );
    });
  }

  // ---------- staff actions ----------

  /** Staff corrects the balance; the comment is mandatory and the change is audited. */
  async manualAdjust(staffId: string, membershipId: string, deltaVisits: number, comment: string) {
    return this.prisma.$transaction(async (tx) => {
      const m = await tx.membership.findUnique({ where: { id: membershipId } });
      if (!m) throw new AppException('NOT_FOUND', 'Membership not found', HttpStatus.NOT_FOUND);
      await lockUser(tx, m.userId);
      if (m.visitsTotal === null) {
        throw new AppException('MEMBERSHIP_INVALID', 'Unlimited membership has no visit balance');
      }
      if ((m.visitsLeft ?? 0) + deltaVisits < m.reserved) {
        throw new AppException(
          'VALIDATION_FAILED',
          'Balance would drop below reserved visits',
          HttpStatus.BAD_REQUEST,
          {
            visitsLeft: m.visitsLeft,
            reserved: m.reserved,
          },
        );
      }
      const balance = await this.ledger.apply(tx, m.id, 'manual_adjust', {
        deltaVisits,
        actorId: staffId,
        comment,
      });
      await this.audit.log(
        {
          actorId: staffId,
          entity: 'membership',
          entityId: m.id,
          action: 'manual_adjust',
          before: { visitsLeft: m.visitsLeft },
          after: { visitsLeft: balance.visitsLeft },
          reason: comment,
        },
        tx,
      );
      return toMembershipDto(
        await tx.membership.findUniqueOrThrow({ where: { id: m.id }, include: typeInclude }),
      );
    });
  }

  async issueByStaff(staffId: string, userId: string, typeId: string, comment?: string) {
    return this.prisma.$transaction(async (tx) => {
      const m = await this.issue(tx, { userId, typeId, actorId: staffId });
      await this.audit.log(
        {
          actorId: staffId,
          entity: 'membership',
          entityId: m.id,
          action: 'issue',
          after: { typeId },
          reason: comment,
        },
        tx,
      );
      return toMembershipDto(m);
    });
  }

  async catalog() {
    const types = await this.prisma.membershipType.findMany({
      where: { isArchived: false, isOnlineSale: true },
      include: { classTypes: { select: { classTypeId: true } } },
      orderBy: [{ sort: 'asc' }, { priceKzt: 'asc' }],
    });
    return types.map((t) => ({
      id: t.id,
      nameRu: t.nameRu,
      nameKk: t.nameKk,
      descriptionRu: t.descriptionRu,
      descriptionKk: t.descriptionKk,
      visitsCount: t.visitsCount,
      validityDays: t.validityDays,
      priceKzt: t.priceKzt,
      pricePerVisitKzt: pricePerVisit(t.priceKzt, t.visitsCount),
      freezeDaysAllowed: t.freezeDaysAllowed,
      activation: t.activation,
      isTrial: t.isTrial,
      badge: t.badge,
      classTypeIds: t.classTypes.map((c) => c.classTypeId),
    }));
  }

  // ---------- background jobs (CLAUDE.md, «Абонементы») ----------

  /** Unused visits burn when the membership expires (`expire` in the ledger). */
  async expireDue(now = this.clock.now()) {
    const due = await this.prisma.membership.findMany({
      where: { status: { in: ['active', 'frozen'] }, expiresAt: { lte: now } },
      select: { id: true, userId: true },
    });
    for (const { id, userId } of due) {
      await this.prisma.$transaction(async (tx) => {
        await lockUser(tx, userId);
        const m = await tx.membership.findUniqueOrThrow({ where: { id } });
        if (m.status !== 'active' && m.status !== 'frozen') return;
        // reserved visits stay: their classes happened before expiry and are settled later
        const burn = m.visitsTotal === null ? 0 : Math.max(0, (m.visitsLeft ?? 0) - m.reserved);
        await tx.membership.update({
          where: { id },
          data: { status: 'expired', frozenFrom: null, frozenUntil: null },
        });
        await this.ledger.apply(tx, id, 'expire', { deltaVisits: -burn });
      });
    }
    return due.length;
  }

  /** Activation on first visit that never happened: activate after auto_activate_days. */
  async autoActivateDue(now = this.clock.now()) {
    const due = await this.prisma.membership.findMany({
      where: { status: 'pending_activation', activateBy: { lte: now } },
      select: { id: true, activateBy: true },
    });
    for (const m of due) {
      await this.prisma.$transaction((tx) => this.activate(tx, m.id, m.activateBy!, null));
    }
    return due.length;
  }

  /** Freeze period over: the membership is active again. */
  async unfreezeDue(now = this.clock.now()) {
    const due = await this.prisma.membership.findMany({
      where: { status: 'frozen', frozenUntil: { lte: now } },
      select: { id: true },
    });
    for (const { id } of due) {
      await this.prisma.$transaction(async (tx) => {
        const updated = await tx.membership.updateMany({
          where: { id, status: 'frozen' },
          data: { status: 'active', frozenFrom: null, frozenUntil: null },
        });
        if (updated.count) await this.ledger.apply(tx, id, 'unfreeze', {});
      });
    }
    return due.length;
  }

  /** "Membership expires in N days" push, once per membership. */
  async notifyExpiring(now = this.clock.now()) {
    const s = await this.settings.get();
    const due = await this.prisma.membership.findMany({
      where: {
        status: 'active',
        expiryNotifiedAt: null,
        expiresAt: { gt: now, lte: new Date(now.getTime() + s.notify_expiry_days * DAY) },
      },
    });
    const notices: Notice[] = [];
    for (const m of due) {
      await this.prisma.membership.update({ where: { id: m.id }, data: { expiryNotifiedAt: now } });
      if (m.visitsTotal !== null && (m.visitsLeft ?? 0) - m.reserved <= 0) continue;
      const last = new Date(m.expiresAt!.getTime() - 1);
      notices.push({
        userId: m.userId,
        type: 'membership_expiring',
        params: { date: formatDate(last, s.timezone) },
        data: { membershipId: m.id },
      });
    }
    await this.notifications.send(notices);
    return notices.length;
  }

  /** Notice when a debit leaves exactly `notify_visits_left` visits. */
  async lowBalanceNotice(
    membershipId: string,
    balance: { visitsLeft: number | null },
    userId: string,
  ): Promise<Notice | null> {
    if (balance.visitsLeft === null) return null;
    const s = await this.settings.get();
    if (balance.visitsLeft !== s.notify_visits_left) return null;
    return {
      userId,
      type: 'visits_left_low',
      params: { left: balance.visitsLeft },
      data: { membershipId },
    };
  }
}

function formatDate(d: Date, timeZone: string) {
  return new Intl.DateTimeFormat('ru-RU', { timeZone, day: '2-digit', month: '2-digit' }).format(d);
}
