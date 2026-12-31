import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import type {
  CampaignAudience,
  CampaignDto,
  CampaignInput,
  CampaignSegment,
  CampaignStats,
} from '@elastica/shared';
import { Clock } from '../../common/clock.js';
import type { Tx } from '../../common/db/tx.js';
import { AppException } from '../../common/errors/app-exception.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { fullName } from '../clients/clients-admin.service.js';
import { type PushMessage, PushSender } from '../notifications/push-sender.js';
import { ReceiptsService } from '../notifications/receipts.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { quietUntil } from './quiet-hours.js';
import { CONSENTED, normalizeSegment, segmentSql } from './segments.js';

const DAY = 86_400_000;
const BATCH = 100;
const LIST_MAX = 100;
/** One batch at a time over all instances: the weekly limit is counted under this lock. */
const SEND_LOCK = 7_007_001;

const include = {
  createdBy: { select: { firstName: true, lastName: true } },
} satisfies Prisma.CampaignInclude;
type Row = Prisma.CampaignGetPayload<{ include: typeof include }>;

const EMPTY_STATS: CampaignStats = {
  recipients: 0,
  pending: 0,
  sent: 0,
  skipped: 0,
  withPush: 0,
  delivered: 0,
  pushFailed: 0,
  opened: 0,
  skippedByReason: {},
};

/**
 * Mailings: push and an in-app message to a segment. Only clients who agreed to news and offers
 * get them, never at night, at most `marketing_max_per_week` in 7 days, and once per campaign.
 */
@Injectable()
export class CampaignsService {
  private readonly logger = new Logger(CampaignsService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(PushSender) private readonly push: PushSender,
    @Inject(ReceiptsService) private readonly receipts: ReceiptsService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  // ---------- drafts ----------

  async list(): Promise<CampaignDto[]> {
    const rows = await this.prisma.campaign.findMany({
      include,
      orderBy: { createdAt: 'desc' },
      take: LIST_MAX,
    });
    return this.toDtos(rows);
  }

  async get(id: string): Promise<CampaignDto> {
    const row = await this.prisma.campaign.findUnique({ where: { id }, include });
    if (!row) throw notFound();
    return (await this.toDtos([row]))[0]!;
  }

  async create(input: CampaignInput, actorId: string) {
    const c = await this.prisma.campaign.create({
      data: { ...this.data(input), createdById: actorId },
    });
    await this.log(c.id, 'create', actorId, input);
    return this.get(c.id);
  }

  /** Only a draft can be edited: cancel a scheduled mailing first. */
  async update(id: string, input: CampaignInput, actorId: string) {
    await this.move(id, ['draft'], this.data(input));
    await this.log(id, 'update', actorId, input);
    return this.get(id);
  }

  async remove(id: string, actorId: string) {
    const { count } = await this.prisma.campaign.deleteMany({ where: { id, status: 'draft' } });
    if (!count) await this.refuse(id);
    await this.log(id, 'delete', actorId);
  }

  async audience(segment: CampaignSegment, branchId: string | null): Promise<CampaignAudience> {
    const [row] = await this.prisma.$queryRaw<CampaignAudience[]>`
      SELECT COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE ${CONSENTED})::int AS consented,
        COUNT(*) FILTER (WHERE ${CONSENTED} AND EXISTS (
          SELECT 1 FROM push_tokens pt WHERE pt.user_id = u.id))::int AS "withPush"
      FROM users u WHERE u.id IN (${segmentSql(segment, branchId, this.clock.now())})`;
    return row!;
  }

  // ---------- starting and stopping ----------

  /** `at` = null: as soon as possible, which at night means after the quiet hours. */
  async schedule(id: string, at: Date | null, actorId: string) {
    const now = this.clock.now();
    if (at && at.getTime() < now.getTime() - 60_000) {
      throw new AppException('VALIDATION_FAILED', 'Time is in the past', HttpStatus.BAD_REQUEST, {
        field: 'at',
      });
    }
    await this.move(id, ['draft'], { status: 'scheduled', scheduledAt: at ?? now });
    await this.log(id, at ? 'schedule' : 'send', actorId, { at: at ?? now });
    return this.get(id);
  }

  /** Stops a mailing: those who have not got it yet will not. */
  async cancel(id: string, actorId: string) {
    await this.prisma.$transaction(async (tx) => {
      await lockSending(tx); // wait for the batch in progress, then nothing more goes out
      const { count } = await tx.campaign.updateMany({
        where: { id, status: { in: ['scheduled', 'sending'] } },
        data: { status: 'cancelled', finishedAt: this.clock.now() },
      });
      if (!count) return this.refuse(id);
      await tx.campaignRecipient.updateMany({
        where: { campaignId: id, status: 'pending' },
        data: { status: 'skipped', reason: 'cancelled' },
      });
    });
    await this.log(id, 'cancel', actorId);
    return this.get(id);
  }

  /** The message to the devices of the employee who wrote it. Not counted anywhere. */
  async test(id: string, actorId: string) {
    const c = await this.prisma.campaign.findUnique({ where: { id } });
    if (!c) throw notFound();
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: actorId },
      select: { pushTokens: { select: { token: true } } },
    });
    const tokens = user.pushTokens.map((t) => t.token);
    if (!tokens.length) return { devices: 0 };
    const results = await this.push.send(
      (['Ru', 'Kk'] as const).map((l) => ({
        tokens,
        title: c[`title${l}`],
        body: c[`body${l}`],
        data: { type: 'marketing', link: c.link },
      })),
    );
    await this.receipts.record(results, [null, null]);
    return { devices: new Set(results.filter((r) => r.ok).map((r) => r.token)).size };
  }

  // ---------- the job ----------

  /** Starts due mailings and sends the next batches. Returns how many messages went out. */
  async sendDue(now = this.clock.now()): Promise<number> {
    if (quietUntil(now, await this.settings.get())) return 0;
    const due = await this.prisma.campaign.findMany({
      where: { OR: [{ status: 'sending' }, { status: 'scheduled', scheduledAt: { lte: now } }] },
      orderBy: { scheduledAt: 'asc' },
      select: { id: true },
    });
    let total = 0;
    for (const { id } of due) {
      try {
        await this.start(id, now);
        for (let n: number | null; (n = await this.sendBatch(id, now)) !== null;) total += n;
      } catch (err) {
        // the mailing stays `sending` and goes on at the next run
        this.logger.error(`campaign ${id}: ${(err as Error).message}`);
      }
    }
    return total;
  }

  /** The list of recipients is made here, not when the mailing was written. */
  private async start(id: string, now: Date) {
    await this.prisma.$transaction(async (tx) => {
      await lockSending(tx);
      const c = await tx.campaign.findUnique({ where: { id } });
      if (c?.status !== 'scheduled') return;
      const segment = segmentSql(c.segment as CampaignSegment, c.branchId, now);
      const [size] = await tx.$queryRaw<Array<{ n: number }>>`
        SELECT COUNT(*)::int AS n FROM (${segment}) x`;
      await tx.$executeRaw`
        INSERT INTO campaign_recipients (id, campaign_id, user_id, updated_at)
        SELECT gen_random_uuid(), ${id}::uuid, u.id, ${now}
        FROM users u WHERE u.id IN (${segment}) AND ${CONSENTED}
        ON CONFLICT (campaign_id, user_id) DO NOTHING`;
      await tx.campaign.update({
        where: { id },
        data: { status: 'sending', startedAt: now, audienceSize: size!.n },
      });
    });
  }

  /**
   * Marks up to 100 recipients as sent together with their in-app message, commits, and only
   * then pushes. A crash in between loses a push at worst; it never sends one twice.
   * Returns null when the mailing is over.
   */
  private async sendBatch(id: string, now: Date): Promise<number | null> {
    const batch = await this.prisma.$transaction(
      async (tx) => {
        await lockSending(tx);
        const c = await tx.campaign.findUnique({ where: { id } });
        if (c?.status !== 'sending') return null; // stopped or finished by someone else
        const rows = await tx.campaignRecipient.findMany({
          where: { campaignId: id, status: 'pending' },
          orderBy: { id: 'asc' },
          take: BATCH,
          include: { user: { include: { pushTokens: { select: { token: true } } } } },
        });
        if (!rows.length) {
          await tx.campaign.update({ where: { id }, data: { status: 'sent', finishedAt: now } });
          return null;
        }
        const s = await this.settings.get(null, tx);
        const recent = await tx.campaignRecipient.groupBy({
          by: ['userId'],
          where: {
            userId: { in: rows.map((r) => r.userId) },
            status: 'sent',
            sentAt: { gt: new Date(now.getTime() - 7 * DAY) },
          },
          _count: true,
        });
        const got = new Map(recent.map((r) => [r.userId, r._count]));

        const out: Array<{ recipientId: string; notificationId: string; message: PushMessage }> =
          [];
        for (const r of rows) {
          const u = r.user;
          const reason =
            u.deletedAt || u.isBlocked || u.mergedIntoId
              ? 'account_closed'
              : !u.marketingConsentAt || u.marketingOptOutAt
                ? 'no_consent'
                : (got.get(u.id) ?? 0) >= s.marketing_max_per_week
                  ? 'weekly_limit'
                  : null;
          if (reason) {
            await tx.campaignRecipient.update({
              where: { id: r.id },
              data: { status: 'skipped', reason },
            });
            continue;
          }
          const kk = u.locale === 'kk';
          const title = kk ? c.titleKk : c.titleRu;
          const body = kk ? c.bodyKk : c.bodyRu;
          const data = { campaignId: id, link: c.link };
          const n = await tx.notification.create({
            data: { userId: u.id, type: 'marketing', title, body, data, createdAt: now },
          });
          const tokens = u.pushTokens.map((t) => t.token);
          await tx.campaignRecipient.update({
            where: { id: r.id },
            data: {
              status: 'sent',
              sentAt: now,
              notificationId: n.id,
              pushStatus: tokens.length ? 'queued' : null,
            },
          });
          out.push({
            recipientId: r.id,
            notificationId: n.id,
            message: {
              tokens,
              title,
              body,
              data: { ...data, type: 'marketing', notificationId: n.id },
            },
          });
        }
        return out;
      },
      { timeout: 30_000 },
    );
    if (batch === null) return null;

    const pushes = batch.filter((b) => b.message.tokens.length);
    if (pushes.length) {
      const results = await this.push.send(pushes.map((b) => b.message));
      const accepted = await this.receipts.record(
        results,
        pushes.map((b) => b.notificationId),
      );
      const ids = (ok: boolean) =>
        pushes.filter((_, i) => accepted.has(i) === ok).map((b) => b.recipientId);
      for (const ok of [true, false]) {
        await this.prisma.campaignRecipient.updateMany({
          where: { id: { in: ids(ok) }, pushStatus: 'queued' },
          data: { pushStatus: ok ? 'accepted' : 'failed' },
        });
      }
      await this.prisma.notification.updateMany({
        where: {
          id: { in: pushes.filter((_, i) => accepted.has(i)).map((b) => b.notificationId) },
        },
        data: { sentAt: now },
      });
    }
    return batch.length;
  }

  // ---------- helpers ----------

  private data(input: CampaignInput) {
    return { ...input, segment: normalizeSegment(input.segment) as Prisma.InputJsonObject };
  }

  /** Conditional update, so two people cannot start or edit the same mailing at once. */
  private async move(
    id: string,
    from: Row['status'][],
    data: Prisma.CampaignUncheckedUpdateManyInput,
  ) {
    const { count } = await this.prisma.campaign.updateMany({
      where: { id, status: { in: from } },
      data,
    });
    if (!count) await this.refuse(id);
  }

  private async refuse(id: string): Promise<never> {
    const c = await this.prisma.campaign.findUnique({ where: { id }, select: { status: true } });
    if (!c) throw notFound();
    throw new AppException('CAMPAIGN_LOCKED', 'Not possible in this state', HttpStatus.CONFLICT, {
      status: c.status,
    });
  }

  private log(id: string, action: string, actorId: string, after?: unknown) {
    return this.audit.log({ actorId, entity: 'campaign', entityId: id, action, after });
  }

  private async toDtos(rows: Row[]): Promise<CampaignDto[]> {
    const ids = rows.map((r) => r.id);
    const s = await this.settings.get();
    const now = this.clock.now();
    const counts = ids.length
      ? await this.prisma.$queryRaw<
          Array<{
            id: string;
            status: 'pending' | 'sent' | 'skipped';
            reason: string | null;
            push: string | null;
            opened: boolean;
            n: number;
          }>
        >`
          SELECT r.campaign_id AS id, r.status::text AS status, r.reason, r.push_status AS push,
            n.read_at IS NOT NULL AS opened, COUNT(*)::int AS n
          FROM campaign_recipients r LEFT JOIN notifications n ON n.id = r.notification_id
          WHERE r.campaign_id = ANY(${ids}::uuid[]) GROUP BY 1, 2, 3, 4, 5`
      : [];
    return rows.map((r) => {
      const stats: CampaignStats = { ...EMPTY_STATS, skippedByReason: {} };
      for (const c of counts) {
        if (c.id !== r.id) continue;
        stats.recipients += c.n;
        stats[c.status] += c.n;
        if (c.opened) stats.opened += c.n;
        if (c.push) stats.withPush += c.n;
        if (c.push === 'delivered') stats.delivered += c.n;
        if (c.push === 'failed') stats.pushFailed += c.n;
        if (c.status === 'skipped') {
          const reason = c.reason ?? 'other';
          stats.skippedByReason[reason] = (stats.skippedByReason[reason] ?? 0) + c.n;
        }
      }
      const waits =
        r.status === 'scheduled'
          ? new Date(Math.max(now.getTime(), r.scheduledAt!.getTime()))
          : now;
      return {
        id: r.id,
        titleRu: r.titleRu,
        titleKk: r.titleKk,
        bodyRu: r.bodyRu,
        bodyKk: r.bodyKk,
        link: r.link,
        segment: r.segment as CampaignSegment,
        branchId: r.branchId,
        status: r.status,
        scheduledAt: r.scheduledAt?.toISOString() ?? null,
        startedAt: r.startedAt?.toISOString() ?? null,
        finishedAt: r.finishedAt?.toISOString() ?? null,
        audienceSize: r.audienceSize,
        createdByName: fullName(r.createdBy) ?? '—',
        createdAt: r.createdAt.toISOString(),
        stats,
        quietUntil:
          r.status === 'scheduled' || r.status === 'sending'
            ? (quietUntil(waits, s)?.toISOString() ?? null)
            : null,
      };
    });
  }
}

const notFound = () => new AppException('NOT_FOUND', 'Mailing not found', HttpStatus.NOT_FOUND);

const lockSending = (tx: Tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(${SEND_LOCK}::bigint)`;
