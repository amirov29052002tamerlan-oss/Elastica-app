import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { BookingDto, BookingSource, Settings } from '@elastica/shared';
import type { Booking } from '../../generated/prisma/client.js';
import { Clock } from '../../common/clock.js';
import { isUniqueViolation, lockSession, lockUser, type Tx } from '../../common/db/tx.js';
import { AppException } from '../../common/errors/app-exception.js';
import { DAY, HOUR, MINUTE } from '../../common/time/studio-time.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { LedgerService } from '../memberships/ledger.service.js';
import { MembershipsService } from '../memberships/memberships.service.js';
import {
  type Notice,
  NotificationsService,
  sessionParams,
} from '../notifications/notifications.service.js';
import { toSessionDto } from '../schedule/schedule.service.js';
import { SeatEvents } from '../schedule/seat-events.js';
import { seatsHeld, seatsTaken } from '../schedule/seats.js';
import { SettingsService } from '../settings/settings.service.js';

export function toBookingDto(b: Booking): BookingDto {
  return {
    id: b.id,
    sessionId: b.sessionId,
    userId: b.userId,
    membershipId: b.membershipId,
    status: b.status,
    source: b.source,
    cancelledAt: b.cancelledAt?.toISOString() ?? null,
    createdAt: b.createdAt.toISOString(),
  };
}

export interface BookInput {
  userId: string;
  sessionId: string;
  source: BookingSource;
  actorId: string;
}

const MEMBERSHIP_ERRORS = {
  day_limit: 'MEMBERSHIP_LIMIT_REACHED',
  week_limit: 'MEMBERSHIP_LIMIT_REACHED',
} as const;

@Injectable()
export class BookingsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(MembershipsService) private readonly memberships: MembershipsService,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SeatEvents) private readonly seats: SeatEvents,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  // ---------- booking ----------

  /** POST /bookings: one transaction, the session row locked so the last seat goes to one person. */
  async book(input: BookInput): Promise<BookingDto> {
    const { booking, notices } = await this.prisma.$transaction((tx) => this.bookInTx(tx, input));
    await this.notifications.send(notices);
    await this.seats.changed(input.sessionId);
    return toBookingDto(booking);
  }

  /**
   * The booking rules (CLAUDE.md, «Запись»), for use inside a transaction: also called by the
   * waitlist. Lock order everywhere: session row, then user, then the user's memberships.
   */
  async bookInTx(tx: Tx, input: BookInput): Promise<{ booking: Booking; notices: Notice[] }> {
    const now = this.clock.now();
    await lockSession(tx, input.sessionId);
    const session = await tx.classSession.findUnique({
      where: { id: input.sessionId },
      include: { classType: true },
    });
    if (!session) throw new AppException('NOT_FOUND', 'Session not found', HttpStatus.NOT_FOUND);
    const s = await this.settings.get(session.branchId, tx);

    // 1. session is on, booking is open, seats are free
    if (session.status !== 'scheduled') {
      throw new AppException('SESSION_CANCELLED', 'Session is not open for booking');
    }
    if (now.getTime() >= session.startsAt.getTime() - s.booking_close_minutes * MINUTE) {
      throw new AppException(
        'BOOKING_CLOSED',
        'Booking is closed',
        HttpStatus.UNPROCESSABLE_ENTITY,
        {
          reason: 'closed',
        },
      );
    }
    if (session.startsAt.getTime() > now.getTime() + s.booking_window_days * DAY) {
      throw new AppException(
        'BOOKING_CLOSED',
        'Booking is not open yet',
        HttpStatus.UNPROCESSABLE_ENTITY,
        {
          reason: 'not_open_yet',
          bookingWindowDays: s.booking_window_days,
        },
      );
    }

    // 2. not booked yet, under the active bookings limit
    await lockUser(tx, input.userId);
    const user = await tx.user.findUnique({
      where: { id: input.userId },
      select: { isBlocked: true, deletedAt: true },
    });
    if (!user || user.deletedAt)
      throw new AppException('NOT_FOUND', 'User not found', HttpStatus.NOT_FOUND);
    if (user.isBlocked)
      throw new AppException('ACCOUNT_BLOCKED', 'Account blocked', HttpStatus.FORBIDDEN);
    const existing = await tx.booking.findFirst({
      where: {
        sessionId: session.id,
        userId: input.userId,
        status: { in: ['booked', 'attended'] },
      },
      select: { id: true },
    });
    if (existing) {
      throw new AppException('ALREADY_BOOKED', 'Already booked', HttpStatus.CONFLICT, {
        bookingId: existing.id,
      });
    }
    const taken = await seatsTaken(tx, session.id);
    const held = await seatsHeld(tx, session.id, now, input.userId);
    if (session.capacity - taken - held <= 0) {
      throw new AppException('NO_SEATS', 'No free seats', HttpStatus.CONFLICT, {
        capacity: session.capacity,
      });
    }
    const active = await tx.booking.count({
      where: { userId: input.userId, status: 'booked', session: { startsAt: { gt: now } } },
    });
    if (active >= s.max_active_bookings) {
      throw new AppException(
        'TOO_MANY_ACTIVE_BOOKINGS',
        'Too many active bookings',
        HttpStatus.UNPROCESSABLE_ENTITY,
        {
          max: s.max_active_bookings,
        },
      );
    }

    // 3. a fitting membership, the one expiring first
    const pick = await this.memberships.pickForSession(tx, input.userId, session, s.timezone, {
      lock: true,
    });
    if (!pick.membership) {
      const code =
        pick.reason === 'day_limit' || pick.reason === 'week_limit'
          ? MEMBERSHIP_ERRORS[pick.reason]
          : 'NO_MEMBERSHIP';
      throw new AppException(code, 'No fitting membership', HttpStatus.UNPROCESSABLE_ENTITY, {
        reason: pick.reason,
        classTypeId: session.classTypeId,
      });
    }

    // 4. booking + reserve
    let booking: Booking;
    try {
      booking = await tx.booking.create({
        data: {
          sessionId: session.id,
          userId: input.userId,
          membershipId: pick.membership.id,
          status: 'booked',
          source: input.source,
        },
      });
    } catch (err) {
      if (isUniqueViolation(err))
        throw new AppException('ALREADY_BOOKED', 'Already booked', HttpStatus.CONFLICT);
      throw err;
    }
    await this.ledger.reserve(tx, pick.membership, booking.id, input.actorId);
    await tx.waitlistEntry.updateMany({
      where: {
        sessionId: session.id,
        userId: input.userId,
        status: { in: ['waiting', 'offered'] },
      },
      data: { status: 'accepted' },
    });
    if (input.actorId !== input.userId) {
      await this.audit.log(
        {
          actorId: input.actorId,
          entity: 'booking',
          entityId: booking.id,
          action: 'create',
          after: { userId: input.userId, sessionId: session.id },
        },
        tx,
      );
    }
    const notices: Notice[] = [
      {
        userId: input.userId,
        type: input.source === 'waitlist' ? 'waitlist_booked' : 'booking_confirmed',
        params: sessionParams(session, s.timezone),
        data: { sessionId: session.id, bookingId: booking.id },
      },
    ];
    return { booking, notices };
  }

  // ---------- cancellation ----------

  /**
   * Client cancels her booking: free until `free_cancel_hours` before the start, later the visit
   * burns (`late_cancel_burns`) after an explicit confirmation. Staff cancellations are free
   * unless `asLate`. The freed seat goes to the waitlist.
   */
  async cancel(
    bookingId: string,
    actor: { id: string; staff: boolean },
    opts: { confirmLate?: boolean; asLate?: boolean; reason?: string } = {},
  ): Promise<BookingDto> {
    const found = await this.prisma.booking.findUnique({ where: { id: bookingId } });
    if (!found || (!actor.staff && found.userId !== actor.id)) {
      throw new AppException('NOT_FOUND', 'Booking not found', HttpStatus.NOT_FOUND);
    }
    const now = this.clock.now();
    const { booking, freed } = await this.prisma.$transaction(async (tx) => {
      await lockSession(tx, found.sessionId);
      await lockUser(tx, found.userId);
      const b = await tx.booking.findUniqueOrThrow({
        where: { id: bookingId },
        include: { session: true, membership: { select: { id: true, visitsTotal: true } } },
      });
      if (b.status !== 'booked') {
        throw new AppException(
          'BOOKING_NOT_CANCELLABLE',
          'Booking is not active',
          HttpStatus.CONFLICT,
          { status: b.status },
        );
      }
      if (!actor.staff && b.session.startsAt <= now) {
        throw new AppException(
          'BOOKING_NOT_CANCELLABLE',
          'Session already started',
          HttpStatus.CONFLICT,
        );
      }
      const s = await this.settings.get(b.session.branchId, tx);
      const late = actor.staff
        ? !!opts.asLate
        : b.session.startsAt.getTime() - now.getTime() < s.free_cancel_hours * HOUR;
      if (late && !actor.staff && !opts.confirmLate) {
        throw new AppException(
          'LATE_CANCEL_CONFIRM_REQUIRED',
          'Late cancellation must be confirmed',
          HttpStatus.CONFLICT,
          {
            hours: s.free_cancel_hours,
            burns: s.late_cancel_burns,
          },
        );
      }
      const burn = late && s.late_cancel_burns;
      if (b.membership) {
        if (burn) await this.ledger.debit(tx, b.membership, b.id, actor.id, 'late_cancel');
        else
          await this.ledger.release(
            tx,
            b.membership,
            b.id,
            actor.id,
            late ? 'late_cancel_free' : 'cancel',
          );
      }
      const updated = await tx.booking.update({
        where: { id: b.id },
        data: {
          status: late ? 'late_cancel' : 'cancelled',
          cancelledAt: now,
          cancelledBy: actor.id,
          cancelReason: opts.reason ?? null,
        },
      });
      if (actor.staff && actor.id !== b.userId) {
        await this.audit.log(
          {
            actorId: actor.id,
            entity: 'booking',
            entityId: b.id,
            action: late ? 'late_cancel' : 'cancel',
            reason: opts.reason,
          },
          tx,
        );
      }
      return { booking: updated, freed: b.session.startsAt > now };
    });
    if (freed) await this.seats.freed(booking.sessionId);
    else await this.seats.changed(booking.sessionId);
    return toBookingDto(booking);
  }

  // ---------- reading ----------

  async myBookings(userId: string, scope: 'upcoming' | 'past', limit: number) {
    const now = this.clock.now();
    const rows = await this.prisma.booking.findMany({
      where:
        scope === 'upcoming'
          ? { userId, status: 'booked', session: { endsAt: { gt: now } } }
          : {
              userId,
              OR: [{ status: { not: 'booked' } }, { session: { endsAt: { lte: now } } }],
            },
      include: {
        session: {
          include: {
            classType: true,
            trainer: { include: { user: { select: { firstName: true, lastName: true } } } },
            room: { select: { id: true, name: true } },
            _count: {
              select: {
                bookings: { where: { status: { in: ['booked', 'attended'] } } },
                waitlist: { where: { status: { in: ['waiting', 'offered'] } } },
              },
            },
          },
        },
      },
      orderBy: { session: { startsAt: scope === 'upcoming' ? 'asc' : 'desc' } },
      take: limit,
    });
    return rows.map((b) => ({
      ...toBookingDto(b),
      session: toSessionDto(
        b.session,
        0,
        b.status === 'booked' || b.status === 'attended' ? b.id : null,
      ),
    }));
  }

  // ---------- jobs ----------

  /**
   * No check-in by `no_show_after_end_min` after the end: status no_show, the visit burns
   * (`no_show_burns`) or the reserve is released.
   */
  async markNoShows(now = this.clock.now()) {
    const s0 = await this.settings.get();
    const candidates = await this.prisma.booking.findMany({
      where: {
        status: 'booked',
        session: {
          status: { not: 'cancelled' },
          endsAt: { lte: new Date(now.getTime() - s0.no_show_after_end_min * MINUTE) },
        },
      },
      select: { id: true },
    });
    let marked = 0;
    for (const { id } of candidates) {
      const notices = await this.prisma.$transaction(async (tx) => {
        const b = await tx.booking.findUniqueOrThrow({
          where: { id },
          include: {
            session: { include: { classType: true } },
            membership: { select: { id: true, visitsTotal: true } },
          },
        });
        await lockSession(tx, b.sessionId);
        await lockUser(tx, b.userId);
        const fresh = await tx.booking.findUniqueOrThrow({ where: { id } });
        if (fresh.status !== 'booked') return [];
        const s: Settings = await this.settings.get(b.session.branchId, tx);
        if (now.getTime() < b.session.endsAt.getTime() + s.no_show_after_end_min * MINUTE)
          return [];
        await tx.booking.update({ where: { id }, data: { status: 'no_show' } });
        marked++;
        if (!b.membership) return [];
        if (!s.no_show_burns) {
          await this.ledger.release(tx, b.membership, id, null, 'no_show_free');
          return [];
        }
        const balance = await this.ledger.debit(tx, b.membership, id, null, 'no_show');
        const out: Notice[] = [
          {
            userId: b.userId,
            type: 'booking_no_show',
            params: sessionParams(b.session, s.timezone),
            data: { bookingId: id },
          },
        ];
        const low = await this.memberships.lowBalanceNotice(b.membership.id, balance, b.userId);
        if (low) out.push(low);
        return out;
      });
      await this.notifications.send(notices);
    }
    return marked;
  }

  /** Reminder `reminder_hours` before the class, once per booking. */
  async sendReminders(now = this.clock.now()) {
    const s0 = await this.settings.get();
    const due = await this.prisma.booking.findMany({
      where: {
        status: 'booked',
        reminderSentAt: null,
        session: {
          status: 'scheduled',
          startsAt: { gt: now, lte: new Date(now.getTime() + s0.reminder_hours * HOUR) },
        },
      },
      include: { session: { include: { classType: true } } },
    });
    const notices: Notice[] = [];
    for (const b of due) {
      const claimed = await this.prisma.booking.updateMany({
        where: { id: b.id, reminderSentAt: null },
        data: { reminderSentAt: now },
      });
      if (!claimed.count) continue;
      const s = await this.settings.get(b.session.branchId);
      notices.push({
        userId: b.userId,
        type: 'reminder',
        params: sessionParams(b.session, s.timezone),
        data: { sessionId: b.sessionId, bookingId: b.id },
      });
    }
    await this.notifications.send(notices);
    return notices.length;
  }
}
