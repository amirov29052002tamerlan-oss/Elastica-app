import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import type { VisitStats } from '@elastica/shared';
import { Clock } from '../../common/clock.js';
import { AppException } from '../../common/errors/app-exception.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { OtpService } from '../auth/otp.service.js';
import { BookingsService } from '../bookings/bookings.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { visitStreaks } from './visit-stats.js';

const FAVORITES = 3;

@Injectable()
export class ClientsService {
  private readonly logger = new Logger(ClientsService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(BookingsService) private readonly bookings: BookingsService,
    @Inject(OtpService) private readonly otp: OtpService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  /** Profile stats from `checkins` (CLAUDE.md, «Профиль»): no extra tables. */
  async stats(userId: string): Promise<VisitStats> {
    const s = await this.settings.get();
    const rows = await this.prisma.checkin.findMany({
      where: { userId },
      select: {
        booking: {
          select: {
            session: {
              select: {
                startsAt: true,
                classType: { select: { id: true, nameRu: true, nameKk: true, color: true } },
              },
            },
          },
        },
      },
    });
    const sessions = rows.map((r) => r.booking.session);
    const counts = new Map<string, { ct: (typeof sessions)[number]['classType']; count: number }>();
    for (const { classType } of sessions) {
      const c = counts.get(classType.id) ?? { ct: classType, count: 0 };
      c.count++;
      counts.set(classType.id, c);
    }
    const favorites = [...counts.values()]
      .sort((a, b) => b.count - a.count || a.ct.nameRu.localeCompare(b.ct.nameRu))
      .slice(0, FAVORITES)
      .map(({ ct, count }) => ({
        classTypeId: ct.id,
        nameRu: ct.nameRu,
        nameKk: ct.nameKk,
        color: ct.color,
        count,
      }));
    return {
      ...visitStreaks(
        sessions.map((x) => x.startsAt),
        this.clock.now(),
        s.timezone,
      ),
      total: sessions.length,
      favorites,
    };
  }

  /** The web page of account deletion: whoever holds the phone may delete its account. */
  async deleteAccountByCode(phone: string, code: string): Promise<void> {
    await this.otp.verify(phone, code);
    const user = await this.prisma.user.findUnique({ where: { phone }, select: { id: true } });
    if (user) await this.deleteAccount(user.id); // no account: nothing to delete, same answer
  }

  /**
   * Account deletion (required by App Store and Google Play). Personal data is anonymized;
   * bookings, memberships, orders and the ledger stay for financial reports. Future bookings
   * are cancelled for free so the seats go back to the schedule.
   */
  async deleteAccount(userId: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt) {
      throw new AppException('NOT_FOUND', 'User not found', HttpStatus.NOT_FOUND);
    }
    if (user.roles.some((r) => r !== 'client')) {
      throw new AppException(
        'FORBIDDEN',
        'Staff accounts are removed by the owner',
        HttpStatus.FORBIDDEN,
      );
    }
    const now = this.clock.now();
    const upcoming = await this.prisma.booking.findMany({
      where: { userId, status: 'booked', session: { startsAt: { gt: now } } },
      select: { id: true },
    });
    for (const b of upcoming) {
      // staff-style cancellation: always free, no late-cancel confirmation
      await this.bookings.cancel(b.id, { id: userId, staff: true }, { reason: 'account_deleted' });
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.waitlistEntry.updateMany({
        where: { userId, status: { in: ['waiting', 'offered'] } },
        data: { status: 'cancelled' },
      });
      await tx.pushToken.deleteMany({ where: { userId } });
      await tx.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.userGoal.deleteMany({ where: { userId } });
      if (user.phone) await tx.otpCode.deleteMany({ where: { phone: user.phone } });
      // Free text about her and old names and phones in the audit log: who did what stays,
      // the personal data does not.
      await tx.clientNote.deleteMany({ where: { clientId: userId } });
      await tx.auditLog.updateMany({
        where: {
          OR: [
            { entity: 'user', entityId: userId },
            { entity: 'client_note', before: { path: ['clientId'], equals: userId } },
          ],
        },
        data: { before: Prisma.DbNull, after: Prisma.DbNull },
      });
      await tx.user.update({
        where: { id: userId },
        data: {
          phone: null,
          firstName: null,
          lastName: null,
          birthDate: null,
          marketingConsentAt: null,
          marketingOptOutAt: now,
          deletedAt: now,
        },
      });
      await this.audit.log(
        { actorId: userId, entity: 'user', entityId: userId, action: 'anonymize' },
        tx,
      );
    });
    this.logger.log(`user ${userId} anonymized`);
  }
}
