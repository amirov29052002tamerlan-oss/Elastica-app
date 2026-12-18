import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  type AdminSessionDto,
  type AdminSessionsQuery,
  type CopyWeek,
  type CreateTemplate,
  type TemplatePreview,
  addDays,
  isoWeekday,
  zonedDate,
  zonedTimeToUtc,
} from '@elastica/shared';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { isStaff } from '../../common/auth/auth-user.js';
import { Clock } from '../../common/clock.js';
import { isExclusionViolation } from '../../common/db/tx.js';
import { AppException } from '../../common/errors/app-exception.js';
import { DAY, MINUTE } from '../../common/time/studio-time.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { sessionInclude, toSessionDto } from './schedule.service.js';

/** Staff views of the schedule: the week grid, template preview and copying a week. */
@Injectable()
export class ScheduleAdminService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  /**
   * Sessions of a period, cancelled ones included. A trainer without an admin role sees only
   * her own sessions, whatever filter she sends.
   */
  async list(q: AdminSessionsQuery, user: AuthUser): Promise<AdminSessionDto[]> {
    const from = new Date(q.from);
    const to = new Date(q.to);
    if (to.getTime() - from.getTime() > 62 * DAY || to <= from) {
      throw new AppException(
        'VALIDATION_FAILED',
        'Period must be positive and at most 62 days',
        HttpStatus.BAD_REQUEST,
      );
    }
    let trainerId = q.trainerId;
    if (!isStaff(user)) {
      const own = await this.prisma.trainer.findUnique({
        where: { userId: user.id },
        select: { id: true },
      });
      if (!own) return [];
      trainerId = own.id;
    }
    const rows = await this.prisma.classSession.findMany({
      where: {
        startsAt: { gte: from, lt: to },
        ...(q.branchId ? { branchId: q.branchId } : {}),
        ...(trainerId ? { trainerId } : {}),
      },
      include: sessionInclude,
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
      take: 2000,
    });
    const attended = rows.length
      ? await this.prisma.booking.groupBy({
          by: ['sessionId'],
          where: { sessionId: { in: rows.map((r) => r.id) }, status: 'attended' },
          _count: { _all: true },
        })
      : [];
    const attendedBy = new Map(attended.map((a) => [a.sessionId, a._count._all]));
    return rows.map((r) => ({
      ...toSessionDto(r, 0, null),
      templateId: r.templateId,
      cancelReason: r.cancelReason,
      attended: attendedBy.get(r.id) ?? 0,
    }));
  }

  /**
   * What creating a template would do: the dates it would get sessions on within the booking
   * window, and those where the room or the trainer is already busy (they will be skipped).
   */
  async previewTemplate(input: CreateTemplate): Promise<TemplatePreview> {
    const room = await this.prisma.room.findUnique({ where: { id: input.roomId } });
    if (!room) throw new AppException('NOT_FOUND', 'Room not found', HttpStatus.NOT_FOUND);
    const s = await this.settings.get(room.branchId);
    const now = this.clock.now();
    const today = zonedDate(now, s.timezone);
    const dates: string[] = [];
    const conflicts: TemplatePreview['conflicts'] = [];
    for (let d = 0; d <= s.booking_window_days; d++) {
      const date = addDays(today, d);
      if (!input.weekdays.includes(isoWeekday(date))) continue;
      if (date < input.validFrom || (input.validTo && date > input.validTo)) continue;
      const startsAt = zonedTimeToUtc(date, input.startTime, s.timezone);
      if (startsAt <= now) continue;
      const endsAt = new Date(startsAt.getTime() + input.durationMin * MINUTE);
      const overlap = {
        status: { not: 'cancelled' as const },
        startsAt: { lt: endsAt },
        endsAt: { gt: startsAt },
      };
      const [roomBusy, trainerBusy] = await Promise.all([
        this.prisma.classSession.count({ where: { ...overlap, roomId: room.id } }),
        this.prisma.classSession.count({ where: { ...overlap, trainerId: input.trainerId } }),
      ]);
      if (roomBusy) conflicts.push({ date, reason: 'room_busy' });
      else if (trainerBusy) conflicts.push({ date, reason: 'trainer_busy' });
      else dates.push(date);
    }
    return { dates, conflicts };
  }

  /**
   * Copies every scheduled session of a week of the branch to another week, same weekday and
   * local time. Slots where the room or trainer is busy, or that are already in the past, are
   * skipped; copying twice does not duplicate (the same slot is busy the second time).
   */
  async copyWeek(input: CopyWeek, actorId: string) {
    if (isoWeekday(input.fromWeek) !== 1 || isoWeekday(input.toWeek) !== 1) {
      throw new AppException(
        'VALIDATION_FAILED',
        'Weeks must start on Monday',
        HttpStatus.BAD_REQUEST,
      );
    }
    if (input.fromWeek === input.toWeek) {
      throw new AppException('VALIDATION_FAILED', 'Weeks must differ', HttpStatus.BAD_REQUEST);
    }
    const s = await this.settings.get(input.branchId);
    const from = zonedTimeToUtc(input.fromWeek, '00:00', s.timezone);
    const to = zonedTimeToUtc(addDays(input.fromWeek, 7), '00:00', s.timezone);
    const shiftDays = Math.round((Date.parse(input.toWeek) - Date.parse(input.fromWeek)) / DAY);
    const sessions = await this.prisma.classSession.findMany({
      where: {
        branchId: input.branchId,
        status: { not: 'cancelled' },
        startsAt: { gte: from, lt: to },
      },
      orderBy: { startsAt: 'asc' },
    });
    const now = this.clock.now();
    let created = 0;
    let skipped = 0;
    for (const src of sessions) {
      // local wall-clock time is kept across DST-free zones and any future rule change
      const localDate = addDays(zonedDate(src.startsAt, s.timezone), shiftDays);
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: s.timezone,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).format(src.startsAt);
      const startsAt = zonedTimeToUtc(localDate, parts, s.timezone);
      if (startsAt <= now) {
        skipped++;
        continue;
      }
      try {
        await this.prisma.classSession.create({
          data: {
            branchId: src.branchId,
            classTypeId: src.classTypeId,
            trainerId: src.trainerId,
            roomId: src.roomId,
            startsAt,
            endsAt: new Date(startsAt.getTime() + (src.endsAt.getTime() - src.startsAt.getTime())),
            capacity: src.capacity,
            level: src.level,
          },
        });
        created++;
      } catch (err) {
        if (!isExclusionViolation(err)) throw err;
        skipped++;
      }
    }
    await this.audit.log({
      actorId,
      entity: 'schedule',
      entityId: input.branchId,
      action: 'copy_week',
      after: { ...input, created, skipped },
    });
    return { created, skipped };
  }
}
