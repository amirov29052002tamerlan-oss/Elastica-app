import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  type AltegioImportReport,
  type AltegioReconcileReport,
  type AltegioRun,
  type AltegioRunKind,
} from '@elastica/shared';
import type { Prisma } from '../../../generated/prisma/client.js';
import { AppException } from '../../../common/errors/app-exception.js';
import { Clock } from '../../../common/clock.js';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { AltegioError } from './client/altegio-client.js';

/** A run that has not finished in this time is treated as crashed. */
const STALE_MS = 3 * 60 * 60 * 1000;

type RunRow = Prisma.AltegioRunGetPayload<object>;

/** Import and reconciliation runs: one at a time, with a stored report. */
@Injectable()
export class AltegioRunsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async start(input: {
    kind: AltegioRunKind;
    dryRun: boolean;
    actorId: string | null;
    basedOnId?: string | null;
  }): Promise<RunRow> {
    const now = this.clock.now();
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('altegio-run'))`;
      await tx.altegioRun.updateMany({
        where: { status: 'running', startedAt: { lt: new Date(now.getTime() - STALE_MS) } },
        data: { status: 'failed', error: 'STALE', finishedAt: now },
      });
      const running = await tx.altegioRun.count({ where: { status: 'running' } });
      if (running) {
        throw new AppException(
          'ALTEGIO_RUN_IN_PROGRESS',
          'An Altegio run is in progress',
          HttpStatus.CONFLICT,
        );
      }
      return tx.altegioRun.create({
        data: {
          kind: input.kind,
          dryRun: input.dryRun,
          startedById: input.actorId,
          basedOnId: input.basedOnId ?? null,
          startedAt: now,
        },
      });
    });
  }

  async finish(id: string, report: AltegioImportReport | AltegioReconcileReport, summary?: object) {
    await this.prisma.altegioRun.update({
      where: { id },
      data: {
        status: 'done',
        finishedAt: this.clock.now(),
        report: JSON.parse(JSON.stringify(report)) as Prisma.InputJsonValue,
        summary: summary
          ? (JSON.parse(JSON.stringify(summary)) as Prisma.InputJsonValue)
          : undefined,
      },
    });
  }

  /** Error text is a code, never Altegio's message (which may quote client data). */
  async fail(id: string, err: unknown, partial?: AltegioImportReport | AltegioReconcileReport) {
    const error =
      err instanceof AltegioError
        ? `${err.code} (HTTP ${err.status})`
        : err instanceof AppException
          ? err.code
          : 'INTERNAL';
    await this.prisma.altegioRun.update({
      where: { id },
      data: {
        status: 'failed',
        error,
        finishedAt: this.clock.now(),
        report: partial
          ? (JSON.parse(JSON.stringify(partial)) as Prisma.InputJsonValue)
          : undefined,
      },
    });
  }

  async get(id: string): Promise<AltegioRun> {
    const run = await this.prisma.altegioRun.findUnique({ where: { id } });
    if (!run) throw new AppException('NOT_FOUND', 'Run not found', HttpStatus.NOT_FOUND);
    return (await this.toDtos([run]))[0]!;
  }

  async list(kind: AltegioRunKind | undefined, limit: number): Promise<AltegioRun[]> {
    const rows = await this.prisma.altegioRun.findMany({
      where: kind ? { kind } : {},
      orderBy: [{ startedAt: 'desc' }, { createdAt: 'desc' }],
      take: limit,
    });
    return this.toDtos(rows);
  }

  async latest(where: Prisma.AltegioRunWhereInput): Promise<AltegioRun | null> {
    const row = await this.prisma.altegioRun.findFirst({
      where,
      orderBy: [{ startedAt: 'desc' }, { createdAt: 'desc' }],
    });
    return row ? (await this.toDtos([row]))[0]! : null;
  }

  async toDtos(rows: RunRow[]): Promise<AltegioRun[]> {
    const ids = [...new Set(rows.map((r) => r.startedById).filter((x): x is string => !!x))];
    const users = await this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, firstName: true, lastName: true },
    });
    const name = (id: string | null) => {
      const u = users.find((x) => x.id === id);
      return u ? [u.firstName, u.lastName].filter(Boolean).join(' ') || null : null;
    };
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      dryRun: r.dryRun,
      status: r.status,
      startedByName: name(r.startedById),
      basedOnId: r.basedOnId,
      error: r.error,
      startedAt: r.startedAt.toISOString(),
      finishedAt: r.finishedAt?.toISOString() ?? null,
      import: r.kind === 'import' ? ((r.report as AltegioImportReport | null) ?? null) : null,
      reconcile:
        r.kind === 'reconcile' ? ((r.report as AltegioReconcileReport | null) ?? null) : null,
    }));
  }
}
