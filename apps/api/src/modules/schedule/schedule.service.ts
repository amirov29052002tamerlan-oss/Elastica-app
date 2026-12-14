import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  type CreateSession,
  type CreateTemplate,
  type SessionDetailDto,
  type SessionDto,
  type SessionListQuery,
  type UpdateSession,
  addDays,
  isoWeekday,
  zonedDate,
  zonedParts,
  zonedTimeToUtc,
} from '@elastica/shared';
import type { Prisma } from '../../generated/prisma/client.js';
import { Clock } from '../../common/clock.js';
import { isExclusionViolation, lockSession, lockUser } from '../../common/db/tx.js';
import { AppException } from '../../common/errors/app-exception.js';
import { DAY, MINUTE } from '../../common/time/studio-time.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { LedgerService } from '../memberships/ledger.service.js';
import { MembershipsService } from '../memberships/memberships.service.js';
import {
  type Notice,
  NotificationsService,
  sessionParams,
} from '../notifications/notifications.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { SeatEvents } from './seat-events.js';
import { seatsTaken } from './seats.js';

export const sessionInclude = {
  classType: { include: { goals: { select: { goal: { select: { code: true } } } } } },
  trainer: { include: { user: { select: { firstName: true, lastName: true } } } },
  room: { select: { id: true, name: true } },
  _count: {
    select: {
      bookings: { where: { status: { in: ['booked', 'attended'] } } },
      waitlist: { where: { status: { in: ['waiting', 'offered'] } } },
    },
  },
} as const satisfies Prisma.ClassSessionInclude;

type SessionRow = Prisma.ClassSessionGetPayload<{ include: typeof sessionInclude }>;

/** Studio-local hour boundaries of the "time of day" filter. */
const DAYPART_HOURS = { morning: [0, 12], day: [12, 17], evening: [17, 24] } as const;

export function toSessionDto(s: SessionRow, held: number, myBookingId: string | null): SessionDto {
  const booked = s._count.bookings;
  return {
    id: s.id,
    branchId: s.branchId,
    startsAt: s.startsAt.toISOString(),
    endsAt: s.endsAt.toISOString(),
    durationMin: Math.round((s.endsAt.getTime() - s.startsAt.getTime()) / MINUTE),
    capacity: s.capacity,
    booked,
    free: s.status === 'scheduled' ? Math.max(0, s.capacity - booked - held) : 0,
    waitlist: s._count.waitlist,
    level: s.level ?? s.classType.level,
    status: s.status,
    classType: {
      id: s.classType.id,
      nameRu: s.classType.nameRu,
      nameKk: s.classType.nameKk,
      color: s.classType.color,
      imageUrl: s.classType.imageUrl,
      goals: s.classType.goals.map((g) => g.goal.code),
    },
    trainer: {
      id: s.trainer.id,
      firstName: s.trainer.user.firstName,
      lastName: s.trainer.user.lastName,
      photoUrl: s.trainer.photoUrl,
    },
    room: s.room,
    myBookingId,
  };
}

@Injectable()
export class ScheduleService {
  private readonly logger = new Logger(ScheduleService.name);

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

  // ---------- reading ----------

  /** Schedule for the app: open booking window by default, with free seats per session. */
  async list(q: SessionListQuery, userId?: string): Promise<SessionDto[]> {
    const now = this.clock.now();
    const s = await this.settings.get(q.branchId);
    const from = q.from ? new Date(q.from) : now;
    const to = q.to ? new Date(q.to) : new Date(now.getTime() + s.booking_window_days * DAY);
    const rows = await this.prisma.classSession.findMany({
      where: {
        startsAt: { gte: from, lt: to },
        status: { not: 'cancelled' },
        ...(q.branchId ? { branchId: q.branchId } : {}),
        ...(q.classTypeIds?.length ? { classTypeId: { in: q.classTypeIds } } : {}),
        ...(q.trainerIds?.length ? { trainerId: { in: q.trainerIds } } : {}),
      },
      include: sessionInclude,
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
      take: 1000,
    });
    const ids = rows.map((r) => r.id);
    const held = await this.heldBySession(ids, now);
    const mine = userId ? await this.myBookings(ids, userId) : new Map<string, string>();

    let result = rows.map((r) => toSessionDto(r, held.get(r.id) ?? 0, mine.get(r.id) ?? null));
    if (q.daypart) {
      const [h0, h1] = DAYPART_HOURS[q.daypart];
      result = result.filter((r) => {
        const h = zonedParts(new Date(r.startsAt), s.timezone).hour;
        return h >= h0 && h < h1;
      });
    }
    if (q.onlyFree) result = result.filter((r) => r.free > 0);
    return result;
  }

  async detail(sessionId: string, userId?: string): Promise<SessionDetailDto> {
    const now = this.clock.now();
    const row = await this.prisma.classSession.findUnique({
      where: { id: sessionId },
      include: sessionInclude,
    });
    if (!row) throw new AppException('NOT_FOUND', 'Session not found', HttpStatus.NOT_FOUND);
    const s = await this.settings.get(row.branchId);
    const held = (await this.heldBySession([row.id], now)).get(row.id) ?? 0;
    const myBookingId = userId
      ? ((await this.myBookings([row.id], userId)).get(row.id) ?? null)
      : null;
    const base = toSessionDto(row, held, myBookingId);

    let membershipToUse: SessionDetailDto['membershipToUse'] = null;
    let myWaitlistEntryId: string | null = null;
    if (userId) {
      const pick = await this.memberships.pickForSession(this.prisma, userId, row, s.timezone);
      if (pick.membership) {
        const m = await this.prisma.membership.findUniqueOrThrow({
          where: { id: pick.membership.id },
          include: { type: true },
        });
        membershipToUse = {
          id: m.id,
          nameRu: m.type.nameRu,
          nameKk: m.type.nameKk,
          visitsLeft: m.visitsLeft === null ? null : m.visitsLeft - m.reserved,
        };
      }
      const entry = await this.prisma.waitlistEntry.findFirst({
        where: { sessionId, userId, status: { in: ['waiting', 'offered'] } },
        select: { id: true },
      });
      myWaitlistEntryId = entry?.id ?? null;
    }
    return {
      ...base,
      classType: {
        ...base.classType,
        descriptionRu: row.classType.descriptionRu,
        descriptionKk: row.classType.descriptionKk,
        whatToBringRu: row.classType.whatToBringRu,
        whatToBringKk: row.classType.whatToBringKk,
      },
      trainer: { ...base.trainer, bioRu: row.trainer.bioRu, bioKk: row.trainer.bioKk },
      freeCancelHours: s.free_cancel_hours,
      membershipToUse,
      myWaitlistEntryId,
    };
  }

  private async heldBySession(ids: string[], now: Date) {
    if (!ids.length) return new Map<string, number>();
    const rows = await this.prisma.waitlistEntry.groupBy({
      by: ['sessionId'],
      where: { sessionId: { in: ids }, status: 'offered', offeredUntil: { gt: now } },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.sessionId, r._count._all]));
  }

  private async myBookings(ids: string[], userId: string) {
    if (!ids.length) return new Map<string, string>();
    const rows = await this.prisma.booking.findMany({
      where: { sessionId: { in: ids }, userId, status: { in: ['booked', 'attended'] } },
      select: { id: true, sessionId: true },
    });
    return new Map(rows.map((r) => [r.sessionId, r.id]));
  }

  // ---------- staff: sessions ----------

  async create(input: CreateSession, actorId: string): Promise<SessionDto> {
    const room = await this.prisma.room.findUnique({ where: { id: input.roomId } });
    if (!room) throw new AppException('NOT_FOUND', 'Room not found', HttpStatus.NOT_FOUND);
    const startsAt = new Date(input.startsAt);
    try {
      const created = await this.prisma.classSession.create({
        data: {
          branchId: room.branchId,
          classTypeId: input.classTypeId,
          trainerId: input.trainerId,
          roomId: room.id,
          startsAt,
          endsAt: new Date(startsAt.getTime() + input.durationMin * MINUTE),
          capacity: input.capacity ?? room.defaultCapacity,
          level: input.level ?? null,
        },
        include: sessionInclude,
      });
      await this.audit.log({
        actorId,
        entity: 'class_session',
        entityId: created.id,
        action: 'create',
        after: input,
      });
      return toSessionDto(created, 0, null);
    } catch (err) {
      throw this.mapScheduleError(err);
    }
  }

  /**
   * Move a session, replace the trainer or change capacity. Booked clients get a push when the
   * time changes; more capacity offers the new seats to the waitlist.
   */
  async update(sessionId: string, patch: UpdateSession, actorId: string): Promise<SessionDto> {
    const before = await this.prisma.classSession.findUnique({
      where: { id: sessionId },
      include: { classType: true },
    });
    if (!before) throw new AppException('NOT_FOUND', 'Session not found', HttpStatus.NOT_FOUND);
    if (before.status !== 'scheduled')
      throw new AppException('SESSION_CANCELLED', 'Session is not scheduled');
    const startsAt = patch.startsAt ? new Date(patch.startsAt) : before.startsAt;
    const duration =
      patch.durationMin ??
      Math.round((before.endsAt.getTime() - before.startsAt.getTime()) / MINUTE);
    let branchId = before.branchId;
    if (patch.roomId) {
      const room = await this.prisma.room.findUnique({ where: { id: patch.roomId } });
      if (!room) throw new AppException('NOT_FOUND', 'Room not found', HttpStatus.NOT_FOUND);
      branchId = room.branchId;
    }
    let updated;
    try {
      updated = await this.prisma.$transaction(async (tx) => {
        await lockSession(tx, sessionId);
        if (patch.capacity !== undefined) {
          const taken = await seatsTaken(tx, sessionId);
          if (patch.capacity < taken) {
            throw new AppException(
              'CAPACITY_BELOW_BOOKED',
              'Capacity below booked seats',
              HttpStatus.CONFLICT,
              { booked: taken },
            );
          }
        }
        return tx.classSession.update({
          where: { id: sessionId },
          data: {
            branchId,
            trainerId: patch.trainerId,
            roomId: patch.roomId,
            capacity: patch.capacity,
            level: patch.level,
            startsAt,
            endsAt: new Date(startsAt.getTime() + duration * MINUTE),
          },
          include: sessionInclude,
        });
      });
    } catch (err) {
      throw this.mapScheduleError(err);
    }
    await this.audit.log({
      actorId,
      entity: 'class_session',
      entityId: sessionId,
      action: 'update',
      before,
      after: patch,
    });

    if (startsAt.getTime() !== before.startsAt.getTime()) {
      const s = await this.settings.get(branchId);
      const booked = await this.prisma.booking.findMany({
        where: { sessionId, status: 'booked' },
        select: { userId: true },
      });
      await this.notifications.send(
        booked.map((b) => ({
          userId: b.userId,
          type: 'session_moved' as const,
          params: sessionParams({ startsAt, classType: before.classType }, s.timezone),
          data: { sessionId },
        })),
      );
    }
    if (patch.capacity !== undefined && patch.capacity > before.capacity)
      await this.seats.freed(sessionId);
    else await this.seats.changed(sessionId);
    return toSessionDto(updated, 0, null);
  }

  /**
   * Studio cancels a session: reserves are released, visits already written off come back with
   * `refund`, the waitlist is closed and everyone booked gets a push.
   */
  async cancel(sessionId: string, reason: string, actorId: string) {
    const notices: Notice[] = [];
    await this.prisma.$transaction(async (tx) => {
      await lockSession(tx, sessionId);
      const session = await tx.classSession.findUnique({
        where: { id: sessionId },
        include: { classType: true },
      });
      if (!session) throw new AppException('NOT_FOUND', 'Session not found', HttpStatus.NOT_FOUND);
      if (session.status === 'cancelled') return;
      const s = await this.settings.get(session.branchId, tx);
      const now = this.clock.now();
      await tx.classSession.update({
        where: { id: sessionId },
        data: { status: 'cancelled', cancelReason: reason },
      });

      const bookings = await tx.booking.findMany({
        where: { sessionId, status: { in: ['booked', 'attended', 'late_cancel', 'no_show'] } },
        include: { membership: { select: { id: true, visitsTotal: true } } },
        orderBy: { userId: 'asc' },
      });
      for (const b of bookings) {
        await lockUser(tx, b.userId);
        if (b.membership) {
          if (b.status === 'booked') {
            await this.ledger.release(tx, b.membership, b.id, actorId, 'session_cancelled');
          } else {
            const debited = await tx.membershipLedger.count({
              where: { bookingId: b.id, op: 'debit' },
            });
            const refunded = await tx.membershipLedger.count({
              where: { bookingId: b.id, op: 'refund' },
            });
            if (debited > refunded)
              await this.ledger.refund(tx, b.membership, b.id, actorId, 'session_cancelled');
          }
        }
        await tx.booking.update({
          where: { id: b.id },
          data: {
            status: 'cancelled',
            cancelledAt: now,
            cancelReason: 'session_cancelled',
            cancelledBy: actorId,
          },
        });
        if (b.status === 'booked' || b.status === 'attended') {
          notices.push({
            userId: b.userId,
            type: 'session_cancelled',
            params: sessionParams(session, s.timezone),
            data: { sessionId },
          });
        }
      }
      await tx.waitlistEntry.updateMany({
        where: { sessionId, status: { in: ['waiting', 'offered'] } },
        data: { status: 'cancelled' },
      });
      await this.audit.log(
        {
          actorId,
          entity: 'class_session',
          entityId: sessionId,
          action: 'cancel',
          reason,
          after: { bookings: bookings.length },
        },
        tx,
      );
    });
    await this.notifications.send(notices);
    await this.seats.changed(sessionId);
    return { cancelledBookings: notices.length };
  }

  private mapScheduleError(err: unknown) {
    if (isExclusionViolation(err)) {
      return new AppException(
        'SCHEDULE_CONFLICT',
        'Room or trainer is busy at this time',
        HttpStatus.CONFLICT,
      );
    }
    return err;
  }

  // ---------- templates ----------

  async createTemplates(input: CreateTemplate, actorId: string) {
    const room = await this.prisma.room.findUnique({ where: { id: input.roomId } });
    if (!room) throw new AppException('NOT_FOUND', 'Room not found', HttpStatus.NOT_FOUND);
    const created = await this.prisma.$transaction(
      input.weekdays.map((weekday) =>
        this.prisma.scheduleTemplate.create({
          data: {
            classTypeId: input.classTypeId,
            trainerId: input.trainerId,
            roomId: room.id,
            weekday,
            startTime: input.startTime,
            durationMin: input.durationMin,
            capacity: input.capacity ?? room.defaultCapacity,
            level: input.level ?? null,
            validFrom: new Date(`${input.validFrom}T00:00:00Z`),
            validTo: input.validTo ? new Date(`${input.validTo}T00:00:00Z`) : null,
          },
        }),
      ),
    );
    for (const t of created) {
      await this.audit.log({
        actorId,
        entity: 'schedule_template',
        entityId: t.id,
        action: 'create',
        after: t,
      });
    }
    await this.generateFromTemplates();
    return created.map(toTemplateDto);
  }

  async listTemplates() {
    const rows = await this.prisma.scheduleTemplate.findMany({
      orderBy: [{ weekday: 'asc' }, { startTime: 'asc' }],
    });
    return rows.map(toTemplateDto);
  }

  async updateTemplate(
    id: string,
    patch: { validTo?: string | null; capacity?: number },
    actorId: string,
  ) {
    const before = await this.prisma.scheduleTemplate.findUnique({ where: { id } });
    if (!before) throw new AppException('NOT_FOUND', 'Template not found', HttpStatus.NOT_FOUND);
    const t = await this.prisma.scheduleTemplate.update({
      where: { id },
      data: {
        capacity: patch.capacity,
        validTo:
          patch.validTo === undefined
            ? undefined
            : patch.validTo === null
              ? null
              : new Date(`${patch.validTo}T00:00:00Z`),
      },
    });
    await this.audit.log({
      actorId,
      entity: 'schedule_template',
      entityId: id,
      action: 'update',
      before,
      after: patch,
    });
    return toTemplateDto(t);
  }

  /**
   * Job: creates sessions from templates for the open booking window. Existing sessions of a
   * template (also cancelled ones) are not recreated; a slot taken by another session is skipped.
   */
  async generateFromTemplates(now = this.clock.now()) {
    const templates = await this.prisma.scheduleTemplate.findMany({ include: { room: true } });
    let created = 0;
    for (const t of templates) {
      const s = await this.settings.get(t.room.branchId);
      const today = zonedDate(now, s.timezone);
      const validFrom = t.validFrom.toISOString().slice(0, 10);
      const validTo = t.validTo?.toISOString().slice(0, 10);
      for (let d = 0; d <= s.booking_window_days; d++) {
        const date = addDays(today, d);
        if (isoWeekday(date) !== t.weekday || date < validFrom || (validTo && date > validTo))
          continue;
        const startsAt = zonedTimeToUtc(date, t.startTime, s.timezone);
        if (startsAt <= now) continue;
        const exists = await this.prisma.classSession.findFirst({
          where: { templateId: t.id, startsAt },
          select: { id: true },
        });
        if (exists) continue;
        try {
          await this.prisma.classSession.create({
            data: {
              branchId: t.room.branchId,
              templateId: t.id,
              classTypeId: t.classTypeId,
              trainerId: t.trainerId,
              roomId: t.roomId,
              startsAt,
              endsAt: new Date(startsAt.getTime() + t.durationMin * MINUTE),
              capacity: t.capacity,
              level: t.level,
            },
          });
          created++;
        } catch (err) {
          if (!isExclusionViolation(err)) throw err;
          this.logger.warn(`template ${t.id}: slot ${startsAt.toISOString()} is busy, skipped`);
        }
      }
    }
    return created;
  }

  /** Job: sessions that ended become `completed`. */
  async completeEnded(now = this.clock.now()) {
    const r = await this.prisma.classSession.updateMany({
      where: { status: 'scheduled', endsAt: { lte: now } },
      data: { status: 'completed' },
    });
    return r.count;
  }
}

function toTemplateDto(t: {
  id: string;
  classTypeId: string;
  trainerId: string;
  roomId: string;
  weekday: number;
  startTime: string;
  durationMin: number;
  capacity: number;
  level: string | null;
  validFrom: Date;
  validTo: Date | null;
}) {
  return {
    id: t.id,
    classTypeId: t.classTypeId,
    trainerId: t.trainerId,
    roomId: t.roomId,
    weekday: t.weekday,
    startTime: t.startTime,
    durationMin: t.durationMin,
    capacity: t.capacity,
    level: t.level,
    validFrom: t.validFrom.toISOString().slice(0, 10),
    validTo: t.validTo?.toISOString().slice(0, 10) ?? null,
  };
}
