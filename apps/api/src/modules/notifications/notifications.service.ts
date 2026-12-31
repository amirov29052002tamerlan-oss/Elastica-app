import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { type Locale, resources, zonedParts } from '@elastica/shared';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { type PushMessage, PushSender } from './push-sender.js';
import { ReceiptsService } from './receipts.service.js';

export const NOTIFICATION_TYPES = [
  'booking_confirmed',
  'reminder',
  'session_cancelled',
  'session_moved',
  'waitlist_offer',
  'waitlist_booked',
  'waitlist_buy_membership',
  'visits_left_low',
  'membership_expiring',
  'booking_no_show',
  'payment_paid',
  'payment_refunded',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** A notification to send once the transaction that caused it has committed. */
export interface Notice {
  userId: string;
  type: NotificationType;
  params?: Record<string, string | number>;
  data?: Record<string, unknown>;
}

/** Session-related template params: class name in both languages and studio-local time. */
export function sessionParams(
  session: { startsAt: Date; classType: { nameRu: string; nameKk: string } },
  timeZone: string,
) {
  const p = zonedParts(session.startsAt, timeZone);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    classType_ru: session.classType.nameRu,
    classType_kk: session.classType.nameKk,
    time: `${pad(p.day)}.${pad(p.month)}, ${pad(p.hour)}:${pad(p.minute)}`,
  };
}

export function render(type: NotificationType, locale: Locale, params: Notice['params'] = {}) {
  const tpl = resources[locale].translation.notifications[type];
  const fill = (s: string) =>
    s.replace(/\{\{(\w+)\}\}/g, (_, k: string) =>
      String(params[`${k}_${locale}`] ?? params[k] ?? ''),
    );
  return { title: fill(tpl.title), body: fill(tpl.body) };
}

/** Stores notifications in the user's language and pushes them to the user's devices. */
@Injectable()
export class NotificationsService implements OnApplicationShutdown {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(PushSender) private readonly push: PushSender,
    @Inject(ReceiptsService) private readonly receipts: ReceiptsService,
  ) {}

  /** Pushes on their way to a remote service, so a shutdown can wait for them. */
  private readonly inFlight = new Set<Promise<void>>();

  async onApplicationShutdown() {
    await Promise.all(this.inFlight);
  }

  /** Never throws: a failed push must not fail the action that caused it. */
  async send(notices: readonly Notice[]) {
    for (const n of notices) {
      try {
        const user = await this.prisma.user.findUnique({
          where: { id: n.userId },
          select: { locale: true, deletedAt: true, pushTokens: { select: { token: true } } },
        });
        if (!user || user.deletedAt) continue;
        const { title, body } = render(n.type, user.locale, n.params);
        const data = (n.data ?? null) as Prisma.InputJsonValue | null;
        const row = await this.prisma.notification.create({
          data: { userId: n.userId, type: n.type, title, body, data: data ?? undefined },
        });
        if (user.pushTokens.length) {
          const pushed = this.deliver(row.id, {
            tokens: user.pushTokens.map((t) => t.token),
            title,
            body,
            data: { ...n.data, type: n.type, notificationId: row.id },
          });
          // a booking must not wait for a slow push service
          if (this.push.remote) this.track(pushed);
          else await pushed;
        }
      } catch (err) {
        this.logger.error(`notification ${n.type} failed: ${(err as Error).message}`);
      }
    }
  }

  private track(p: Promise<void>) {
    this.inFlight.add(p);
    void p.finally(() => this.inFlight.delete(p));
  }

  private async deliver(notificationId: string, message: PushMessage) {
    try {
      const results = await this.push.send([message]);
      const accepted = await this.receipts.record(results, [notificationId]);
      if (accepted.has(0)) {
        await this.prisma.notification.update({
          where: { id: notificationId },
          data: { sentAt: new Date() },
        });
      }
    } catch (err) {
      this.logger.error(`push failed: ${(err as Error).message}`);
    }
  }

  unreadCount(userId: string) {
    return this.prisma.notification.count({ where: { userId, readAt: null } });
  }

  async markAllRead(userId: string) {
    await this.prisma.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() },
    });
  }

  list(userId: string, limit = 50) {
    return this.prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }

  async markRead(userId: string, id: string) {
    await this.prisma.notification.updateMany({
      where: { id, userId, readAt: null },
      data: { readAt: new Date() },
    });
  }

  async registerPushToken(userId: string, token: string, platform: 'ios' | 'android' | 'web') {
    await this.prisma.pushToken.upsert({
      where: { token },
      create: { userId, token, platform },
      update: { userId, platform, lastSeenAt: new Date() },
    });
  }
}
