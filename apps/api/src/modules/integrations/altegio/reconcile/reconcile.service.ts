import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  addDays,
  type AltegioMismatch,
  type AltegioReconcileReport,
  zonedDate,
  zonedTimeToUtc,
} from '@elastica/shared';
import { Clock } from '../../../../common/clock.js';
import { PrismaService } from '../../../../prisma/prisma.service.js';
import { SettingsService } from '../../../settings/settings.service.js';
import { AltegioGateway } from '../altegio.gateway.js';
import { altegioExpiry, visitsLeftOf } from '../mapper.js';
import { diffMembership } from '../mirror/diff.js';
import { AltegioRunsService } from '../runs.service.js';

const MAX_ROWS = 1000;

/**
 * Nightly reconciliation (CLAUDE.md «Интеграция с Altegio»): every membership linked to
 * Altegio is compared with its Altegio twin (visits left, expiry, freeze), and live
 * memberships that exist only here are listed (sold in the app while mirroring: the admin
 * enters them in Altegio, decision 3). Nothing is corrected automatically: the report has
 * «Отправить наше значение» for each row. The stage is done when it shows 100%.
 */
@Injectable()
export class AltegioReconcileService {
  private readonly logger = new Logger(AltegioReconcileService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AltegioGateway) private readonly gateway: AltegioGateway,
    @Inject(AltegioRunsService) private readonly runs: AltegioRunsService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async start(actorId: string | null) {
    this.gateway.assertConfigured();
    return this.runs.start({ kind: 'reconcile', dryRun: false, actorId });
  }

  async execute(runId: string): Promise<AltegioReconcileReport> {
    const api = this.gateway.api();
    try {
      const tz = (await this.settings.get()).timezone;
      const linked = await this.prisma.membership.findMany({
        where: { altegioId: { not: null } },
        include: { user: true, type: true },
        orderBy: { createdAt: 'asc' },
      });
      const theirs = new Map(
        (await api.membershipsByIds(linked.map((m) => m.altegioId!))).map((m) => [m.id, m]),
      );
      const mismatches: AltegioMismatch[] = [];
      const row = (
        m: (typeof linked)[number],
        field: AltegioMismatch['field'],
        ours: string | null,
        theirsValue: string | null,
      ): AltegioMismatch => ({
        field,
        membershipId: m.id,
        altegioId: m.altegioId,
        clientId: m.userId,
        clientName: [m.user.firstName, m.user.lastName].filter(Boolean).join(' ') || null,
        typeName: m.type.nameRu,
        ours,
        theirs: theirsValue,
      });
      let total = 0;
      let matched = 0;
      for (const m of linked) {
        const t = theirs.get(m.altegioId!);
        // an expired or refunded membership that Altegio no longer lists is fine
        if (!t) {
          if (m.status === 'expired' || m.status === 'cancelled') continue;
          total++;
          mismatches.push(row(m, 'missing_in_altegio', m.status, null));
          continue;
        }
        total++;
        const diffs = diffMembership(m, t, tz);
        if (!diffs.length) matched++;
        for (const d of diffs) mismatches.push(row(m, d.field, d.ours, d.theirs));
      }
      // live memberships that Altegio does not know (decision 3)
      const firstImport = await this.prisma.altegioRun.findFirst({
        where: { kind: 'import', dryRun: false, status: 'done' },
        orderBy: { startedAt: 'asc' },
      });
      if (firstImport) {
        const onlyHere = await this.prisma.membership.findMany({
          where: {
            altegioId: null,
            status: { in: ['active', 'frozen', 'pending_activation'] },
            createdAt: { gte: firstImport.startedAt },
            user: { altegioId: { not: null } },
          },
          include: { user: true, type: true },
          orderBy: { createdAt: 'asc' },
        });
        // sold in Altegio after the move: not here at all
        const known = new Set(
          (
            await this.prisma.membership.findMany({
              where: { altegioId: { not: null } },
              select: { altegioId: true },
            })
          ).map((x) => x.altegioId),
        );
        const now = this.clock.now();
        let from = zonedDate(firstImport.startedAt, tz);
        const today = zonedDate(now, tz);
        while (from <= today) {
          const to = addDays(from, 30) < today ? addDays(from, 30) : today;
          for (const t of await api.membershipsCreated(from, to)) {
            if (known.has(t.id)) continue;
            known.add(t.id);
            const left = visitsLeftOf(t);
            const expired = t.expiration_date && altegioExpiry(t.expiration_date, tz) <= now;
            if (expired || (left !== null && left !== undefined && left <= 0)) continue;
            mismatches.push({
              field: 'only_altegio',
              membershipId: null,
              altegioId: t.id,
              clientId: null,
              clientName: null,
              typeName: t.type?.title ?? null,
              ours: null,
              theirs: `${left ?? '∞'} / ${t.number ?? '—'}`,
            });
          }
          from = addDays(to, 1);
        }
        for (const m of onlyHere) {
          mismatches.push(
            row(
              m,
              'only_elastica',
              `${m.visitsLeft ?? '∞'} / ${m.expiresAt ? zonedDate(new Date(m.expiresAt.getTime() - 1), tz) : '—'}`,
              null,
            ),
          );
        }
      }
      const report: AltegioReconcileReport = {
        total,
        matched,
        matchedPercent: total === 0 ? 100 : Math.floor((matched / total) * 1000) / 10,
        mismatches: mismatches.slice(0, MAX_ROWS),
        requests: api.requests,
      };
      await this.runs.finish(runId, report);
      return report;
    } catch (e) {
      this.logger.error(`reconcile ${runId} failed: ${(e as Error).name}`);
      await this.runs.fail(runId, e);
      throw e;
    }
  }

  /**
   * The nightly job (every few minutes, acts once a day): after altegio_reconcile_time in
   * studio time, when the mode is not `off` and no nightly run happened today.
   */
  async nightly(now: Date = this.clock.now()): Promise<number> {
    if (!this.gateway.configured) return 0;
    const s = await this.settings.get();
    if (s.altegio_mode === 'off') return 0;
    const at = zonedTimeToUtc(zonedDate(now, s.timezone), s.altegio_reconcile_time, s.timezone);
    if (now < at) return 0;
    const done = await this.prisma.altegioRun.count({
      where: { kind: 'reconcile', startedById: null, startedAt: { gte: at } },
    });
    if (done) return 0;
    const run = await this.start(null).catch(() => null); // another run in progress: next time
    if (!run) return 0;
    await this.execute(run.id).catch(() => undefined); // the failure is stored on the run
    return 1;
  }
}
