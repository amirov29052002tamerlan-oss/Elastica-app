import { Inject, Injectable } from '@nestjs/common';
import { Clock } from '../../common/clock.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ExpoPushSender } from './expo-push-sender.js';
import { type PushResult, PushSender } from './push-sender.js';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
/** Expo has the receipt about 15 minutes after the push and keeps it for a day. */
const READY_AFTER = 15 * MIN;
const LOST_AFTER = DAY;
const KEEP = 7 * DAY;
const BATCH = 1000;

/** Follows a push after it was handed over: delivered or not, and is the device still there. */
@Injectable()
export class ReceiptsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(PushSender) private readonly push: PushSender,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  /**
   * Saves tickets and drops dead devices. `notificationIds[i]` belongs to message `i`.
   * Returns per message whether any device accepted it.
   */
  async record(results: readonly PushResult[], notificationIds: ReadonlyArray<string | null>) {
    const accepted = new Set<number>();
    for (const r of results) if (r.ok) accepted.add(r.message);
    const tickets = results.filter((r) => r.ticketId);
    if (tickets.length) {
      await this.prisma.pushTicket.createMany({
        data: tickets.map((r) => ({
          ticketId: r.ticketId!,
          token: r.token,
          notificationId: notificationIds[r.message] ?? null,
          createdAt: this.clock.now(),
        })),
        skipDuplicates: true,
      });
    }
    await this.dropDead(results.filter((r) => r.error === 'DeviceNotRegistered'));
    return accepted;
  }

  private async dropDead(dead: ReadonlyArray<{ token: string }>) {
    if (dead.length)
      await this.prisma.pushToken.deleteMany({
        where: { token: { in: dead.map((d) => d.token) } },
      });
  }

  /** Job: asks Expo what happened to the pushes sent 15 minutes to a day ago. */
  async check(now = this.clock.now()): Promise<number> {
    if (!(this.push instanceof ExpoPushSender)) return 0;
    const ago = (ms: number) => new Date(now.getTime() - ms);
    await this.prisma.pushTicket.deleteMany({ where: { createdAt: { lt: ago(KEEP) } } });
    await this.prisma.pushTicket.updateMany({
      where: { status: 'pending', createdAt: { lt: ago(LOST_AFTER) } },
      data: { status: 'expired', checkedAt: now },
    });
    const due = await this.prisma.pushTicket.findMany({
      where: { status: 'pending', createdAt: { lte: ago(READY_AFTER) } },
      orderBy: { createdAt: 'asc' },
      take: BATCH,
    });
    if (!due.length) return 0;
    const receipts = await this.push.receipts(due.map((t) => t.ticketId));
    const known = due.flatMap((t) => {
      const receipt = receipts.get(t.ticketId);
      return receipt ? [{ ...t, receipt }] : [];
    });
    const ok = known.filter((t) => t.receipt.ok);
    const bad = known.filter((t) => !t.receipt.ok);
    await this.prisma.pushTicket.updateMany({
      where: { id: { in: ok.map((t) => t.id) } },
      data: { status: 'ok', checkedAt: now },
    });
    for (const t of bad) {
      await this.prisma.pushTicket.update({
        where: { id: t.id },
        data: { status: 'error', error: t.receipt.error ?? null, checkedAt: now },
      });
    }
    const ids = (list: typeof known) => list.flatMap((t) => t.notificationId ?? []);
    // one delivered device is enough; a failure counts only when no device got it
    await this.prisma.campaignRecipient.updateMany({
      where: { notificationId: { in: ids(bad) }, pushStatus: 'accepted' },
      data: { pushStatus: 'failed' },
    });
    await this.prisma.campaignRecipient.updateMany({
      where: { notificationId: { in: ids(ok) } },
      data: { pushStatus: 'delivered' },
    });
    await this.dropDead(bad.filter((t) => t.receipt.error === 'DeviceNotRegistered'));
    return known.length;
  }
}
