import { HttpStatus, Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { WaitlistEntryDto } from '@elastica/shared';
import type { WaitlistEntry } from '../../generated/prisma/client.js';
import { Clock } from '../../common/clock.js';
import { isUniqueViolation, lockSession, lockUser } from '../../common/db/tx.js';
import { AppException } from '../../common/errors/app-exception.js';
import { DAY, HOUR, MINUTE } from '../../common/time/studio-time.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { BookingsService } from '../bookings/bookings.service.js';
import { MembershipsService } from '../memberships/memberships.service.js';
import {
  type Notice,
  NotificationsService,
  sessionParams,
} from '../notifications/notifications.service.js';
import { sessionInclude, toSessionDto } from '../schedule/schedule.service.js';
import { SeatEvents } from '../schedule/seat-events.js';
import { seatsHeld, seatsTaken } from '../schedule/seats.js';
import { SettingsService } from '../settings/settings.service.js';

/**
 * Waitlist (CLAUDE.md, «Лист ожидания»): a queue by join time. A freed seat is offered to the
 * first in line for `waitlist_confirm_minutes`, then to the next. Less than
 * `waitlist_auto_book_hours` before the start the booking is made at once. Someone without a
 * fitting membership is skipped and told to buy one.
 */
@Injectable()
export class WaitlistService implements OnModuleInit {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(BookingsService) private readonly bookings: BookingsService,
    @Inject(MembershipsService) private readonly memberships: MembershipsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(SeatEvents) private readonly seats: SeatEvents,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  onModuleInit() {
    this.seats.onFreed((sessionId) => this.onSeatFreed(sessionId).then(() => undefined));
  }

  private async toDto(e: WaitlistEntry): Promise<WaitlistEntryDto> {
    const position =
      e.status === 'waiting'
        ? (await this.prisma.waitlistEntry.count({
            where: { sessionId: e.sessionId, status: 'waiting', createdAt: { lt: e.createdAt } },
          })) + 1
        : null;
    return {
      id: e.id,
      sessionId: e.sessionId,
      status: e.status,
      position,
      offeredUntil: e.offeredUntil?.toISOString() ?? null,
      createdAt: e.createdAt.toISOString(),
    };
  }

  async join(userId: string, sessionId: string): Promise<WaitlistEntryDto> {
    const now = this.clock.now();
    const entry = await this.prisma.$transaction(async (tx) => {
      await lockSession(tx, sessionId);
      const session = await tx.classSession.findUnique({ where: { id: sessionId } });
      if (!session) throw new AppException('NOT_FOUND', 'Session not found', HttpStatus.NOT_FOUND);
      const s = await this.settings.get(session.branchId, tx);
      if (!s.waitlist_enabled) throw new AppException('WAITLIST_DISABLED', 'Waitlist is disabled');
      if (session.status !== 'scheduled')
        throw new AppException('SESSION_CANCELLED', 'Session is not scheduled');
      if (
        now.getTime() >= session.startsAt.getTime() - s.booking_close_minutes * MINUTE ||
        session.startsAt.getTime() > now.getTime() + s.booking_window_days * DAY
      ) {
        throw new AppException('BOOKING_CLOSED', 'Booking is closed');
      }
      await lockUser(tx, userId);
      const booked = await tx.booking.findFirst({
        where: { sessionId, userId, status: { in: ['booked', 'attended'] } },
        select: { id: true },
      });
      if (booked) throw new AppException('ALREADY_BOOKED', 'Already booked', HttpStatus.CONFLICT);
      const free =
        session.capacity -
        (await seatsTaken(tx, sessionId)) -
        (await seatsHeld(tx, sessionId, now));
      if (free > 0)
        throw new AppException('SEATS_AVAILABLE', 'There are free seats', HttpStatus.CONFLICT, {
          free,
        });
      try {
        return await tx.waitlistEntry.create({ data: { sessionId, userId, createdAt: now } });
      } catch (err) {
        if (isUniqueViolation(err))
          throw new AppException('ALREADY_IN_WAITLIST', 'Already in waitlist', HttpStatus.CONFLICT);
        throw err;
      }
    });
    return this.toDto(entry);
  }

  async leave(userId: string, entryId: string) {
    const entry = await this.prisma.waitlistEntry.findUnique({ where: { id: entryId } });
    if (!entry || entry.userId !== userId) {
      throw new AppException('NOT_FOUND', 'Waitlist entry not found', HttpStatus.NOT_FOUND);
    }
    const updated = await this.prisma.waitlistEntry.updateMany({
      where: { id: entryId, status: { in: ['waiting', 'offered'] } },
      data: { status: 'cancelled' },
    });
    if (updated.count && entry.status === 'offered') await this.seats.freed(entry.sessionId);
  }

  /** Client confirms an offered seat. */
  async accept(userId: string, entryId: string) {
    const now = this.clock.now();
    const entry = await this.prisma.waitlistEntry.findUnique({ where: { id: entryId } });
    if (!entry || entry.userId !== userId) {
      throw new AppException('NOT_FOUND', 'Waitlist entry not found', HttpStatus.NOT_FOUND);
    }
    if (entry.status !== 'offered' || !entry.offeredUntil || entry.offeredUntil <= now) {
      throw new AppException('OFFER_EXPIRED', 'Offer expired', HttpStatus.CONFLICT);
    }
    return this.bookings.book({
      userId,
      sessionId: entry.sessionId,
      source: 'waitlist',
      actorId: userId,
    });
  }

  async mine(userId: string) {
    const rows = await this.prisma.waitlistEntry.findMany({
      where: { userId, status: { in: ['waiting', 'offered'] } },
      include: { session: { include: sessionInclude } },
      orderBy: { createdAt: 'asc' },
    });
    return Promise.all(
      rows.map(async ({ session, ...r }) => ({
        ...(await this.toDto(r)),
        session: toSessionDto(session, 0, null),
      })),
    );
  }

  /** Hands free seats of a session to the queue. Returns how many entries were processed. */
  async onSeatFreed(sessionId: string): Promise<number> {
    const notices: Notice[] = [];
    let processed = 0;
    for (;;) {
      const now = this.clock.now();
      type Step =
        { kind: 'done' } | { kind: 'handled' } | { kind: 'autobook'; entry: WaitlistEntry };
      const step: Step = await this.prisma.$transaction(async (tx) => {
        await lockSession(tx, sessionId);
        const session = await tx.classSession.findUniqueOrThrow({
          where: { id: sessionId },
          include: { classType: true },
        });
        const s = await this.settings.get(session.branchId, tx);
        if (!s.waitlist_enabled || session.status !== 'scheduled') return { kind: 'done' };
        if (now.getTime() >= session.startsAt.getTime() - s.booking_close_minutes * MINUTE)
          return { kind: 'done' };
        const free =
          session.capacity -
          (await seatsTaken(tx, sessionId)) -
          (await seatsHeld(tx, sessionId, now));
        if (free <= 0) return { kind: 'done' };
        const next = await tx.waitlistEntry.findFirst({
          where: { sessionId, status: 'waiting' },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        });
        if (!next) return { kind: 'done' };
        await lockUser(tx, next.userId);
        const params = sessionParams(session, s.timezone);
        const pick = await this.memberships.pickForSession(tx, next.userId, session, s.timezone);
        if (!pick.membership) {
          await tx.waitlistEntry.update({ where: { id: next.id }, data: { status: 'expired' } });
          notices.push({
            userId: next.userId,
            type: 'waitlist_buy_membership',
            params,
            data: { sessionId },
          });
          return { kind: 'handled' };
        }
        if (session.startsAt.getTime() - now.getTime() < s.waitlist_auto_book_hours * HOUR) {
          return { kind: 'autobook', entry: next };
        }
        await tx.waitlistEntry.update({
          where: { id: next.id },
          data: {
            status: 'offered',
            offeredUntil: new Date(now.getTime() + s.waitlist_confirm_minutes * MINUTE),
          },
        });
        notices.push({
          userId: next.userId,
          type: 'waitlist_offer',
          params: { ...params, minutes: s.waitlist_confirm_minutes },
          data: { sessionId, waitlistEntryId: next.id },
        });
        return { kind: 'handled' };
      });
      if (step.kind === 'done') break;
      processed++;
      if (step.kind === 'autobook') {
        try {
          const r = await this.prisma.$transaction((tx) =>
            this.bookings.bookInTx(tx, {
              userId: step.entry.userId,
              sessionId,
              source: 'waitlist',
              actorId: step.entry.userId,
            }),
          );
          notices.push(...r.notices);
        } catch (err) {
          if (!(err instanceof AppException)) throw err;
          // e.g. booking limit reached: skip her, the seat goes to the next in line
          await this.prisma.waitlistEntry.updateMany({
            where: { id: step.entry.id, status: 'waiting' },
            data: { status: 'expired' },
          });
        }
      }
    }
    await this.notifications.send(notices);
    if (processed) await this.seats.changed(sessionId);
    return processed;
  }

  /** Job: unanswered offers expire and the seat goes to the next; queues of started classes close. */
  async expireOffers(now = this.clock.now()) {
    const expired = await this.prisma.waitlistEntry.findMany({
      where: { status: 'offered', offeredUntil: { lte: now } },
      select: { id: true, sessionId: true },
    });
    if (expired.length) {
      await this.prisma.waitlistEntry.updateMany({
        where: { id: { in: expired.map((e) => e.id) }, status: 'offered' },
        data: { status: 'expired' },
      });
    }
    await this.prisma.waitlistEntry.updateMany({
      where: { status: { in: ['waiting', 'offered'] }, session: { startsAt: { lte: now } } },
      data: { status: 'expired' },
    });
    for (const sessionId of new Set(expired.map((e) => e.sessionId))) {
      await this.onSeatFreed(sessionId);
    }
    return expired.length;
  }
}
