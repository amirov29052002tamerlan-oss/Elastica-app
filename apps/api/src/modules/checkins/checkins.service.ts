import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import {
  type BookingStatus,
  type CheckinMethod,
  type CheckinResultDto,
  type QrTokenDto,
  type RosterDto,
  shortName,
} from '@elastica/shared';
import type { Prisma } from '../../generated/prisma/client.js';
import { type AuthUser, isStaff } from '../../common/auth/auth-user.js';
import { Clock } from '../../common/clock.js';
import { isUniqueViolation, lockSession, lockUser, type Tx } from '../../common/db/tx.js';
import { AppException } from '../../common/errors/app-exception.js';
import { enforceRateLimit } from '../../common/rate-limit/rate-limit.js';
import { REDIS } from '../../common/redis/redis.module.js';
import { HOUR, MINUTE } from '../../common/time/studio-time.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { Balance } from '../memberships/ledger.service.js';
import { LedgerService } from '../memberships/ledger.service.js';
import { MembershipsService } from '../memberships/memberships.service.js';
import { type Notice, NotificationsService } from '../notifications/notifications.service.js';
import { SeatEvents } from '../schedule/seat-events.js';
import { seatsHeld, seatsTaken } from '../schedule/seats.js';
import { SettingsService } from '../settings/settings.service.js';
import { CheckinEvents } from './checkin-events.js';
import type { AuthKiosk } from './kiosk.service.js';
import {
  distanceM,
  peekKioskBranch,
  signClientToken,
  verifyClientToken,
  verifyKioskToken,
} from './qr-token.js';
import { QrSecretsService } from './qr-secrets.service.js';

/** How far ahead a booking makes a scan answer "too early" instead of "no booking". */
const TOO_EARLY_LOOKAHEAD = 12 * HOUR;

const bookingInclude = {
  session: { include: { classType: true, trainer: { select: { userId: true } } } },
  membership: { include: { type: { select: { validityDays: true } } } },
  user: { select: { firstName: true, lastName: true } },
} as const satisfies Prisma.BookingInclude;

type BookingRow = Prisma.BookingGetPayload<{ include: typeof bookingInclude }>;

interface CheckinCtx {
  method: CheckinMethod;
  deviceId?: string | null;
  staffId?: string | null;
  /** Staff marking by hand: also allowed for a no-show. */
  manual?: boolean;
  reason?: string;
}

/**
 * Check-in (CLAUDE.md, «QR-отметка посещения»): the client scans the kiosk QR, or the kiosk
 * scans the client's QR, or staff mark by hand. Checks run in the order of the spec and the
 * first failure is returned as an error code. On success, in one transaction: the booking
 * becomes `attended`, the reserved visit is debited through the ledger, a not yet activated
 * membership starts, and a `checkins` row is written.
 */
@Injectable()
export class CheckinsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(MembershipsService) private readonly memberships: MembershipsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(QrSecretsService) private readonly secrets: QrSecretsService,
    @Inject(CheckinEvents) private readonly events: CheckinEvents,
    @Inject(SeatEvents) private readonly seats: SeatEvents,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  // ---------- client scans the kiosk ----------

  async scan(
    userId: string,
    input: { token: string; lat?: number; lng?: number },
  ): Promise<CheckinResultDto> {
    const s0 = await this.settings.get();
    await enforceRateLimit(this.redis, `checkin:${userId}`, s0.checkin_rate_limit_per_min, 60);
    const now = this.clock.now();

    // 1. signature and age
    const branchId = peekKioskBranch(input.token);
    const secret = branchId ? await this.secrets.branchSecret(branchId) : null;
    if (!branchId || !secret) throw qrError('QR_INVALID');
    const s = await this.settings.get(branchId);
    const verified = verifyKioskToken(input.token, secret, now, s.qr_token_ttl_sec);
    if (!verified.ok) throw qrError(verified.code);
    const device = await this.prisma.kioskDevice.findUnique({
      where: { id: verified.claims.deviceId },
      select: { branchId: true, isActive: true },
    });
    if (!device || !device.isActive || device.branchId !== branchId) throw qrError('QR_INVALID');

    // optional: near the studio
    if (s.geo_check_enabled) await this.checkGeo(branchId, s.geo_radius_m, input);

    // 2-4. booking in the window, not checked in yet, membership valid
    return this.checkInNearest(userId, branchId, now, {
      method: 'qr',
      deviceId: verified.claims.deviceId,
    });
  }

  private async checkGeo(branchId: string, radiusM: number, at: { lat?: number; lng?: number }) {
    const branch = await this.prisma.branch.findUniqueOrThrow({
      where: { id: branchId },
      select: { lat: true, lng: true },
    });
    if (branch.lat === null || branch.lng === null) return; // studio location not set: skip
    if (at.lat === undefined || at.lng === undefined) {
      throw new AppException(
        'OUT_OF_GEOFENCE',
        'Location is required',
        HttpStatus.UNPROCESSABLE_ENTITY,
        {
          reason: 'location_required',
          radiusM,
        },
      );
    }
    const d = distanceM(
      { lat: Number(branch.lat), lng: Number(branch.lng) },
      { lat: at.lat, lng: at.lng },
    );
    if (d > radiusM) {
      throw new AppException(
        'OUT_OF_GEOFENCE',
        'Too far from the studio',
        HttpStatus.UNPROCESSABLE_ENTITY,
        {
          reason: 'too_far',
          radiusM,
          distanceM: Math.round(d),
        },
      );
    }
  }

  // ---------- kiosk scans the client (mode client_qr) ----------

  /** The client's personal rotating QR, shown in the app when the studio uses client_qr. */
  async clientQr(userId: string): Promise<QrTokenDto> {
    const s = await this.settings.get();
    if (s.checkin_mode !== 'client_qr') {
      throw new AppException('FORBIDDEN', 'Personal QR is off', HttpStatus.FORBIDDEN, {
        checkinMode: s.checkin_mode,
      });
    }
    const now = this.clock.now();
    const issuedAt = new Date(Math.floor(now.getTime() / 1000) * 1000);
    return {
      token: signClientToken(userId, issuedAt, this.secrets.clientSecret()),
      issuedAt: issuedAt.toISOString(),
      refreshAt: new Date(issuedAt.getTime() + s.qr_rotate_sec * 1000).toISOString(),
      expiresAt: new Date(issuedAt.getTime() + s.qr_token_ttl_sec * 1000).toISOString(),
    };
  }

  async staffScan(kiosk: AuthKiosk, token: string): Promise<CheckinResultDto> {
    const s = await this.settings.get(kiosk.branchId);
    if (s.checkin_mode !== 'client_qr') {
      throw new AppException('FORBIDDEN', 'Personal QR is off', HttpStatus.FORBIDDEN, {
        checkinMode: s.checkin_mode,
      });
    }
    await enforceRateLimit(
      this.redis,
      `checkin-kiosk:${kiosk.deviceId}`,
      s.checkin_rate_limit_per_min * 10,
      60,
    );
    const now = this.clock.now();
    const verified = verifyClientToken(token, this.secrets.clientSecret(), now, s.qr_token_ttl_sec);
    if (!verified.ok) throw qrError(verified.code);
    return this.checkInNearest(verified.claims.userId, kiosk.branchId, now, {
      method: 'qr_staff_scan',
      deviceId: kiosk.deviceId,
    });
  }

  // ---------- finding the booking ----------

  /**
   * The booking to check in: in this branch, starting from `checkin_open_min` before now until
   * `checkin_close_min` after. With two in the window, the one starting closest to now.
   */
  private async checkInNearest(
    userId: string,
    branchId: string,
    now: Date,
    ctx: CheckinCtx,
  ): Promise<CheckinResultDto> {
    const s = await this.settings.get(branchId);
    const from = new Date(now.getTime() - s.checkin_close_min * MINUTE);
    const to = new Date(now.getTime() + s.checkin_open_min * MINUTE);
    const inWindow = await this.prisma.booking.findMany({
      where: {
        userId,
        status: { in: ['booked', 'attended'] },
        session: { branchId, status: { not: 'cancelled' }, startsAt: { gte: from, lte: to } },
      },
      include: { session: { select: { startsAt: true } } },
    });
    const dist = (b: (typeof inWindow)[number]) =>
      Math.abs(b.session.startsAt.getTime() - now.getTime());
    const open = inWindow.filter((b) => b.status === 'booked').sort((a, b) => dist(a) - dist(b));
    if (open[0]) return this.checkIn(open[0].id, ctx);
    if (inWindow.length) {
      throw new AppException('ALREADY_CHECKED_IN', 'Already checked in', HttpStatus.CONFLICT, {
        bookingId: inWindow[0]!.id,
      });
    }
    return this.explainNoBooking(
      userId,
      branchId,
      now,
      s.checkin_open_min,
      s.booking_close_minutes,
    );
  }

  /** Why there is nothing to check in: too early, too late, or no booking (with a suggestion). */
  private async explainNoBooking(
    userId: string,
    branchId: string,
    now: Date,
    openMin: number,
    bookingCloseMin: number,
  ): Promise<never> {
    const next = await this.prisma.booking.findFirst({
      where: {
        userId,
        status: 'booked',
        session: {
          branchId,
          status: 'scheduled',
          startsAt: { gt: now, lte: new Date(now.getTime() + TOO_EARLY_LOOKAHEAD) },
        },
      },
      include: { session: { select: { id: true, startsAt: true } } },
      orderBy: { session: { startsAt: 'asc' } },
    });
    if (next) {
      const opensAt = next.session.startsAt.getTime() - openMin * MINUTE;
      throw new AppException(
        'CHECKIN_TOO_EARLY',
        'Check-in is not open yet',
        HttpStatus.UNPROCESSABLE_ENTITY,
        {
          bookingId: next.id,
          sessionId: next.session.id,
          startsAt: next.session.startsAt.toISOString(),
          openMin,
          opensInMin: Math.ceil((opensAt - now.getTime()) / MINUTE),
        },
      );
    }
    const running = await this.prisma.booking.findFirst({
      where: {
        userId,
        status: 'booked',
        session: {
          branchId,
          status: { not: 'cancelled' },
          startsAt: { lt: now },
          endsAt: { gt: now },
        },
      },
      select: { id: true, sessionId: true },
    });
    if (running) {
      throw new AppException(
        'CHECKIN_CLOSED',
        'Check-in window has passed',
        HttpStatus.UNPROCESSABLE_ENTITY,
        {
          bookingId: running.id,
          sessionId: running.sessionId,
        },
      );
    }
    // offer to book a class that starts soon and still has seats
    const soon = await this.prisma.classSession.findMany({
      where: {
        branchId,
        status: 'scheduled',
        startsAt: {
          gt: new Date(now.getTime() + bookingCloseMin * MINUTE),
          lte: new Date(now.getTime() + openMin * MINUTE),
        },
      },
      include: { classType: true },
      orderBy: { startsAt: 'asc' },
      take: 5,
    });
    const bookable = [];
    for (const session of soon) {
      const taken = await seatsTaken(this.prisma, session.id);
      const held = await seatsHeld(this.prisma, session.id, now);
      const free = session.capacity - taken - held;
      if (free > 0) {
        bookable.push({
          sessionId: session.id,
          startsAt: session.startsAt.toISOString(),
          classTypeNameRu: session.classType.nameRu,
          classTypeNameKk: session.classType.nameKk,
          free,
        });
      }
    }
    throw new AppException(
      'NO_BOOKING',
      'No booking for a class now',
      HttpStatus.UNPROCESSABLE_ENTITY,
      {
        bookable,
      },
    );
  }

  // ---------- the check-in itself ----------

  private async checkIn(bookingId: string, ctx: CheckinCtx): Promise<CheckinResultDto> {
    const found = await this.prisma.booking.findUnique({ where: { id: bookingId } });
    if (!found) throw new AppException('NOT_FOUND', 'Booking not found', HttpStatus.NOT_FOUND);
    const now = this.clock.now();
    const { result, balance, booking } = await this.prisma.$transaction(async (tx) => {
      await lockSession(tx, found.sessionId);
      await lockUser(tx, found.userId);
      const b = await tx.booking.findUniqueOrThrow({
        where: { id: bookingId },
        include: bookingInclude,
      });
      if (b.status === 'attended') {
        throw new AppException('ALREADY_CHECKED_IN', 'Already checked in', HttpStatus.CONFLICT, {
          bookingId: b.id,
        });
      }
      const allowed: BookingStatus[] = ctx.manual ? ['booked', 'no_show'] : ['booked'];
      if (!allowed.includes(b.status)) {
        throw new AppException('CONFLICT', 'Booking is not active', HttpStatus.CONFLICT, {
          status: b.status,
        });
      }
      if (b.status === 'no_show' && !ctx.reason) {
        throw new AppException(
          'VALIDATION_FAILED',
          'A reason is required for a no-show',
          HttpStatus.BAD_REQUEST,
          {
            field: 'reason',
          },
        );
      }

      const balance = await this.writeOff(tx, b, ctx.staffId ?? b.userId);
      await tx.booking.update({ where: { id: b.id }, data: { status: 'attended' } });
      let checkin;
      try {
        checkin = await tx.checkin.create({
          data: {
            bookingId: b.id,
            userId: b.userId,
            branchId: b.session.branchId,
            deviceId: ctx.deviceId ?? null,
            method: ctx.method,
            staffId: ctx.staffId ?? null,
            createdAt: now,
          },
        });
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new AppException('ALREADY_CHECKED_IN', 'Already checked in', HttpStatus.CONFLICT);
        }
        throw err;
      }
      if (ctx.staffId) {
        await this.audit.log(
          {
            actorId: ctx.staffId,
            entity: 'booking',
            entityId: b.id,
            action: 'checkin_manual',
            before: { status: b.status },
            after: { status: 'attended' },
            reason: ctx.reason ?? null,
          },
          tx,
        );
      }
      const m = b.membership
        ? await tx.membership.findUniqueOrThrow({
            where: { id: b.membership.id },
            select: { id: true, visitsTotal: true, visitsLeft: true, reserved: true },
          })
        : null;
      const result: CheckinResultDto = {
        checkinId: checkin.id,
        bookingId: b.id,
        method: ctx.method,
        at: checkin.createdAt.toISOString(),
        session: {
          id: b.session.id,
          startsAt: b.session.startsAt.toISOString(),
          classTypeNameRu: b.session.classType.nameRu,
          classTypeNameKk: b.session.classType.nameKk,
        },
        membership: m,
      };
      return { result, balance, booking: b };
    });

    // after the commit: these read through the pool, not the transaction
    const notices: Notice[] = [];
    if (booking.membership && balance) {
      const low = await this.memberships.lowBalanceNotice(
        booking.membership.id,
        balance,
        booking.userId,
      );
      if (low) notices.push(low);
    }
    await this.notifications.send(notices);
    await this.events.checkedIn({
      branchId: booking.session.branchId,
      feed: {
        checkinId: result.checkinId,
        displayName: shortName(booking.user.firstName, booking.user.lastName),
        classTypeNameRu: result.session.classTypeNameRu,
        classTypeNameKk: result.session.classTypeNameKk,
        sessionStartsAt: result.session.startsAt,
        method: result.method,
        at: result.at,
      },
    });
    await this.events.rosterChanged({
      sessionId: booking.sessionId,
      bookingId: booking.id,
      userId: booking.userId,
      status: 'attended',
      checkedInAt: result.at,
      checkinMethod: result.method,
    });
    return result;
  }

  /**
   * «Абонемент действителен на дату занятия», then the final debit. A no-show that already
   * burned the visit is not debited again.
   */
  private async writeOff(tx: Tx, b: BookingRow, actorId: string): Promise<Balance | null> {
    const m = b.membership;
    if (!m) return null;
    const startsAt = b.session.startsAt;
    if (m.status === 'cancelled') {
      throw new AppException(
        'MEMBERSHIP_EXPIRED',
        'Membership is cancelled',
        HttpStatus.UNPROCESSABLE_ENTITY,
        {
          membershipId: m.id,
        },
      );
    }
    if (
      m.status === 'frozen' &&
      (!m.frozenFrom || m.frozenFrom <= startsAt) &&
      (!m.frozenUntil || startsAt < m.frozenUntil)
    ) {
      throw new AppException(
        'MEMBERSHIP_FROZEN',
        'Membership is frozen',
        HttpStatus.UNPROCESSABLE_ENTITY,
        {
          membershipId: m.id,
          frozenUntil: m.frozenUntil?.toISOString() ?? null,
        },
      );
    }
    if (m.status === 'pending_activation') {
      // activation on first visit: the validity period starts with this class
      await this.memberships.activate(tx, m.id, startsAt, actorId);
    } else if (!m.startsAt || !m.expiresAt || startsAt < m.startsAt || startsAt >= m.expiresAt) {
      throw new AppException(
        'MEMBERSHIP_EXPIRED',
        'Membership is not valid on the class date',
        HttpStatus.UNPROCESSABLE_ENTITY,
        {
          membershipId: m.id,
          expiresAt: m.expiresAt?.toISOString() ?? null,
        },
      );
    }

    if (b.status === 'booked') return this.ledger.debit(tx, m, b.id, actorId, 'checkin');
    // manual check-in of a no-show: the visit was burned already, or only released
    const debited = await tx.membershipLedger.count({ where: { bookingId: b.id, op: 'debit' } });
    if (debited) return null;
    return this.ledger.apply(tx, m.id, 'debit', {
      deltaVisits: m.visitsTotal === null ? 0 : -1,
      bookingId: b.id,
      actorId,
      comment: 'checkin_after_no_show',
    });
  }

  // ---------- staff ----------

  /** Manual check-in by a trainer (own classes) or an admin, at any time. */
  async manual(staff: AuthUser, bookingId: string, reason?: string): Promise<CheckinResultDto> {
    const b = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: { session: { select: { trainer: { select: { userId: true } } } } },
    });
    if (!b) throw new AppException('NOT_FOUND', 'Booking not found', HttpStatus.NOT_FOUND);
    this.assertCanManage(staff, b.session.trainer.userId);
    return this.checkIn(bookingId, { method: 'manual', staffId: staff.id, manual: true, reason });
  }

  /**
   * Admin undoes a check-in made by mistake: the visit is refunded and reserved again, the
   * booking is `booked` as before (later rules, such as no-show, apply as usual).
   */
  async undo(staffId: string, bookingId: string, reason: string) {
    const found = await this.prisma.booking.findUnique({ where: { id: bookingId } });
    if (!found) throw new AppException('NOT_FOUND', 'Booking not found', HttpStatus.NOT_FOUND);
    const updated = await this.prisma.$transaction(async (tx) => {
      await lockSession(tx, found.sessionId);
      await lockUser(tx, found.userId);
      const b = await tx.booking.findUniqueOrThrow({
        where: { id: bookingId },
        include: { checkin: true, membership: { select: { id: true, visitsTotal: true } } },
      });
      if (b.status !== 'attended') {
        throw new AppException('CONFLICT', 'Booking is not checked in', HttpStatus.CONFLICT, {
          status: b.status,
        });
      }
      if (b.membership) {
        await this.ledger.refund(tx, b.membership, b.id, staffId, 'checkin_undone');
        await this.ledger.reserve(tx, b.membership, b.id, staffId);
      }
      if (b.checkin) await tx.checkin.delete({ where: { id: b.checkin.id } });
      await this.audit.log(
        {
          actorId: staffId,
          entity: 'booking',
          entityId: b.id,
          action: 'checkin_undo',
          before: { status: 'attended', checkin: b.checkin },
          after: { status: 'booked' },
          reason,
        },
        tx,
      );
      return tx.booking.update({ where: { id: b.id }, data: { status: 'booked' } });
    });
    await this.events.rosterChanged({
      sessionId: updated.sessionId,
      bookingId: updated.id,
      userId: updated.userId,
      status: 'booked',
      checkedInAt: null,
      checkinMethod: null,
    });
    await this.seats.changed(updated.sessionId);
    return { bookingId: updated.id, status: updated.status };
  }

  /** Group list for the trainer (own classes) and admins. */
  async roster(staff: AuthUser, sessionId: string): Promise<RosterDto> {
    const session = await this.prisma.classSession.findUnique({
      where: { id: sessionId },
      include: {
        classType: true,
        trainer: { select: { userId: true } },
        bookings: {
          include: {
            user: { select: { firstName: true, lastName: true, phone: true } },
            checkin: { select: { createdAt: true, method: true } },
            membership: { include: { type: { select: { nameRu: true } } } },
          },
        },
        waitlist: {
          where: { status: { in: ['waiting', 'offered'] } },
          include: { user: { select: { firstName: true, lastName: true } } },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!session) throw new AppException('NOT_FOUND', 'Session not found', HttpStatus.NOT_FOUND);
    this.assertCanManage(staff, session.trainer.userId);
    const admin = isStaff(staff);

    const userIds = session.bookings.map((b) => b.userId);
    const visits = userIds.length
      ? await this.prisma.booking.groupBy({
          by: ['userId'],
          where: { userId: { in: userIds }, status: 'attended', sessionId: { not: sessionId } },
          _count: { _all: true },
        })
      : [];
    const visitsBy = new Map(visits.map((v) => [v.userId, v._count._all]));
    const order: Record<BookingStatus, number> = {
      attended: 0,
      booked: 1,
      no_show: 2,
      late_cancel: 3,
      cancelled: 4,
    };
    const entries = session.bookings
      .map((b) => ({
        bookingId: b.id,
        userId: b.userId,
        firstName: b.user.firstName,
        lastName: b.user.lastName,
        phone: admin ? b.user.phone : null,
        status: b.status,
        checkedInAt: b.checkin?.createdAt.toISOString() ?? null,
        checkinMethod: b.checkin?.method ?? null,
        visitsInStudio: visitsBy.get(b.userId) ?? 0,
        membershipName: b.membership?.type.nameRu ?? null,
      }))
      .sort(
        (a, b) =>
          order[a.status] - order[b.status] ||
          `${a.firstName ?? ''} ${a.lastName ?? ''}`.localeCompare(
            `${b.firstName ?? ''} ${b.lastName ?? ''}`,
            'ru',
          ),
      );
    return {
      sessionId: session.id,
      startsAt: session.startsAt.toISOString(),
      endsAt: session.endsAt.toISOString(),
      capacity: session.capacity,
      classTypeNameRu: session.classType.nameRu,
      classTypeNameKk: session.classType.nameKk,
      entries,
      waitlist: session.waitlist.map((w, i) => ({
        id: w.id,
        userId: w.userId,
        firstName: w.user.firstName,
        lastName: w.user.lastName,
        status: w.status,
        // queue order by time of joining (offered entries keep their place)
        position: i + 1,
      })),
    };
  }

  /** Admins manage every class; a trainer only her own. */
  assertCanManage(staff: AuthUser, trainerUserId: string) {
    if (isStaff(staff)) return;
    if (staff.roles.includes('trainer') && staff.id === trainerUserId) return;
    throw new AppException('FORBIDDEN', 'Not your class', HttpStatus.FORBIDDEN);
  }
}

function qrError(code: 'QR_INVALID' | 'QR_EXPIRED') {
  return new AppException(
    code,
    code === 'QR_EXPIRED' ? 'QR code is too old' : 'QR code is not valid',
    HttpStatus.UNPROCESSABLE_ENTITY,
  );
}
