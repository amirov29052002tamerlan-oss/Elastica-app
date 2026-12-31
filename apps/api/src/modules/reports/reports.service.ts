import { Inject, Injectable } from '@nestjs/common';
import type {
  ClientsReport,
  NoShowsReport,
  OccupancyReport,
  PaymentProviderKind,
  ReportQuery,
  SalesReport,
  SummaryMetrics,
  SummaryReport,
  VisitsReport,
} from '@elastica/shared';
import { Clock } from '../../common/clock.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { type Period, buckets, previousPeriod, toPeriod } from './period.js';

const { sql } = Prisma;
const MISSED_CLIENTS_MAX = 200;
const VISIT_BANDS = [
  { min: 1, max: 1 },
  { min: 2, max: 4 },
  { min: 5, max: 8 },
  { min: 9, max: null },
] as const;

type Named = { id: string; nameRu: string; nameKk: string };
type Seats = { sessions: number; capacity: number; occupied: number; attended: number };
type Money = {
  count: number;
  paidKzt: number;
  refundCount: number;
  refundedKzt: number;
  netKzt: number;
};

const sumBy = <T>(rows: readonly T[], f: (r: T) => number) => rows.reduce((n, r) => n + f(r), 0);

/**
 * Owner reports (CLAUDE.md, «Админ-панель», п. 8), computed from the live tables on request:
 * there are no aggregates to fall out of step with the data. Definitions are in
 * docs of each method; the days are the studio's.
 */
@Injectable()
export class ReportsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async period(q: ReportQuery): Promise<Period> {
    const branch = q.branchId
      ? await this.prisma.branch.findUnique({
          where: { id: q.branchId },
          select: { timezone: true },
        })
      : null;
    return toPeriod(q.from, q.to, branch?.timezone ?? (await this.settings.get()).timezone);
  }

  private meta = (p: Period) => ({ from: p.from, to: p.to, timezone: p.timezone });

  private branch = (branchId: string | undefined, column: Prisma.Sql) =>
    branchId ? sql`AND ${column} = ${branchId}::uuid` : Prisma.empty;

  // ---------- occupancy ----------

  /**
   * Classes of the period that have ended and were not cancelled. A seat is taken by a visit, a
   * no-show or a booking not marked yet; a late cancellation frees it.
   */
  private seats(p: Period, branchId?: string) {
    return sql`
      SELECT s.id, s.branch_id, s.class_type_id, s.trainer_id, s.capacity,
        EXTRACT(ISODOW FROM s.starts_at AT TIME ZONE ${p.timezone})::int AS weekday,
        EXTRACT(HOUR FROM s.starts_at AT TIME ZONE ${p.timezone})::int AS hour,
        COUNT(b.id) FILTER (WHERE b.status IN ('attended', 'no_show', 'booked'))::int AS occupied,
        COUNT(b.id) FILTER (WHERE b.status = 'attended')::int AS attended
      FROM class_sessions s
      LEFT JOIN bookings b ON b.session_id = s.id
      WHERE s.starts_at >= ${p.start} AND s.starts_at < ${p.end}
        AND s.status <> 'cancelled' AND s.ends_at <= ${this.clock.now()}
        ${this.branch(branchId, sql`s.branch_id`)}
      GROUP BY s.id`;
  }

  private readonly seatSums = sql`
    COUNT(*)::int AS sessions, COALESCE(SUM(x.capacity), 0)::int AS capacity,
    COALESCE(SUM(x.occupied), 0)::int AS occupied, COALESCE(SUM(x.attended), 0)::int AS attended`;

  async occupancy(q: ReportQuery): Promise<OccupancyReport> {
    const p = await this.period(q);
    const seats = this.seats(p, q.branchId);
    const [totals, byClassType, byTrainer, byBranch, byHour] = await Promise.all([
      this.prisma.$queryRaw<Seats[]>`SELECT ${this.seatSums} FROM (${seats}) x`,
      this.prisma.$queryRaw<Array<Named & Seats>>`
        SELECT c.id, c.name_ru AS "nameRu", c.name_kk AS "nameKk", ${this.seatSums}
        FROM (${seats}) x JOIN class_types c ON c.id = x.class_type_id
        GROUP BY c.id ORDER BY SUM(x.occupied)::float / NULLIF(SUM(x.capacity), 0) DESC NULLS LAST, c.name_ru`,
      this.prisma.$queryRaw<Array<Named & Seats>>`
        SELECT t.id, ${trainerName} AS "nameRu", ${trainerName} AS "nameKk", ${this.seatSums}
        FROM (${seats}) x JOIN trainers t ON t.id = x.trainer_id JOIN users u ON u.id = t.user_id
        GROUP BY t.id, u.id ORDER BY SUM(x.occupied)::float / NULLIF(SUM(x.capacity), 0) DESC NULLS LAST, 2`,
      this.prisma.$queryRaw<Array<Named & Seats>>`
        SELECT r.id, r.name AS "nameRu", r.name AS "nameKk", ${this.seatSums}
        FROM (${seats}) x JOIN branches r ON r.id = x.branch_id GROUP BY r.id ORDER BY r.name`,
      this.prisma.$queryRaw<Array<{ weekday: number; hour: number } & Seats>>`
        SELECT x.weekday, x.hour, ${this.seatSums}
        FROM (${seats}) x GROUP BY x.weekday, x.hour ORDER BY x.weekday, x.hour`,
    ]);
    return { period: this.meta(p), totals: totals[0]!, byClassType, byTrainer, byBranch, byHour };
  }

  // ---------- visits ----------

  /** Bookings with status `attended`, by the date of the class. */
  async visits(q: ReportQuery): Promise<VisitsReport> {
    const p = await this.period(q);
    const { step, dates } = buckets(p);
    const from = sql`
      FROM bookings b JOIN class_sessions s ON s.id = b.session_id
      LEFT JOIN checkins k ON k.booking_id = b.id
      JOIN class_types c ON c.id = s.class_type_id
      JOIN branches r ON r.id = s.branch_id
      WHERE b.status = 'attended' AND s.starts_at >= ${p.start} AND s.starts_at < ${p.end}
        ${this.branch(q.branchId, sql`s.branch_id`)}`;
    const [points, byBranch, byClassType, byMethod] = await Promise.all([
      this.prisma.$queryRaw<Array<{ date: string; count: number }>>`
        SELECT ${this.bucket(step, sql`s.starts_at`, p)} AS date, COUNT(*)::int AS count
        ${from} GROUP BY 1`,
      this.prisma.$queryRaw<Array<Named & { count: number }>>`
        SELECT r.id, r.name AS "nameRu", r.name AS "nameKk", COUNT(*)::int AS count
        ${from} GROUP BY r.id ORDER BY count DESC, r.name`,
      this.prisma.$queryRaw<Array<Named & { count: number }>>`
        SELECT c.id, c.name_ru AS "nameRu", c.name_kk AS "nameKk", COUNT(*)::int AS count
        ${from} GROUP BY c.id ORDER BY count DESC, c.name_ru`,
      this.prisma.$queryRaw<VisitsReport['byMethod']>`
        SELECT COALESCE(k.method::text, 'none') AS method, COUNT(*)::int AS count
        ${from} GROUP BY 1 ORDER BY count DESC`,
    ]);
    const map = new Map(points.map((x) => [x.date, x.count]));
    return {
      period: this.meta(p),
      total: sumBy(points, (x) => x.count),
      step,
      points: dates.map((date) => ({ date, count: map.get(date) ?? 0 })),
      byBranch,
      byClassType,
      byMethod,
    };
  }

  private bucket(step: 'day' | 'week', column: Prisma.Sql, p: Period) {
    const local = sql`(${column} AT TIME ZONE ${p.timezone})`;
    return step === 'week'
      ? sql`to_char(date_trunc('week', ${local}), 'YYYY-MM-DD')`
      : sql`to_char(${local}, 'YYYY-MM-DD')`;
  }

  // ---------- sales ----------

  /**
   * Money in by `paid_at` and money back by `refunded_at`, as two kinds of rows: a sale of last
   * month refunded this month lowers this month only.
   */
  private money(p: Period, branchId?: string) {
    const cols = sql`o.id, o.membership_type_id, o.provider, o.branch_id, o.sold_by_id`;
    const only = this.branch(branchId, sql`o.branch_id`);
    return sql`
      SELECT ${cols}, o.paid_at AS at, 1 AS count, o.amount_kzt AS paid, 0 AS refund_count, 0 AS refunded
      FROM orders o
      WHERE o.status IN ('paid', 'refunded') AND o.paid_at >= ${p.start} AND o.paid_at < ${p.end} ${only}
      UNION ALL
      SELECT ${cols}, o.refunded_at, 0, 0, 1, COALESCE(o.refunded_amount_kzt, o.amount_kzt)
      FROM orders o
      WHERE o.status = 'refunded' AND o.refunded_at >= ${p.start} AND o.refunded_at < ${p.end} ${only}`;
  }

  private readonly moneySums = sql`
    COALESCE(SUM(x.count), 0)::int AS count, COALESCE(SUM(x.paid), 0)::float8 AS "paidKzt",
    COALESCE(SUM(x.refund_count), 0)::int AS "refundCount",
    COALESCE(SUM(x.refunded), 0)::float8 AS "refundedKzt",
    COALESCE(SUM(x.paid) - SUM(x.refunded), 0)::float8 AS "netKzt"`;

  async sales(q: ReportQuery): Promise<SalesReport> {
    const p = await this.period(q);
    const { step, dates } = buckets(p);
    const money = this.money(p, q.branchId);
    const [totals, points, byType, byProvider, byBranch] = await Promise.all([
      this.prisma.$queryRaw<Money[]>`SELECT ${this.moneySums} FROM (${money}) x`,
      this.prisma.$queryRaw<SalesReport['points']>`
        SELECT ${this.bucket(step, sql`x.at`, p)} AS date, SUM(x.paid)::float8 AS "paidKzt",
          SUM(x.refunded)::float8 AS "refundedKzt"
        FROM (${money}) x GROUP BY 1`,
      this.prisma.$queryRaw<Array<Named & Money>>`
        SELECT m.id, m.name_ru AS "nameRu", m.name_kk AS "nameKk", ${this.moneySums}
        FROM (${money}) x JOIN membership_types m ON m.id = x.membership_type_id
        GROUP BY m.id ORDER BY "netKzt" DESC, m.name_ru`,
      this.prisma.$queryRaw<Array<{ provider: PaymentProviderKind } & Money>>`
        SELECT x.provider::text AS provider, ${this.moneySums}
        FROM (${money}) x GROUP BY x.provider ORDER BY "netKzt" DESC, 1`,
      this.prisma.$queryRaw<SalesReport['byBranch']>`
        SELECT CASE WHEN x.branch_id IS NOT NULL THEN 'branch'
                    WHEN x.sold_by_id IS NULL AND x.provider NOT IN ('cash', 'card_pos', 'kaspi_qr_pos')
                      THEN 'online'
                    ELSE 'unknown' END AS key,
          x.branch_id AS "branchId", r.name, ${this.moneySums}
        FROM (${money}) x LEFT JOIN branches r ON r.id = x.branch_id
        GROUP BY 1, 2, 3 ORDER BY 1, 3`,
    ]);
    const map = new Map(points.map((x) => [x.date, x]));
    return {
      period: this.meta(p),
      totals: totals[0]!,
      step,
      points: dates.map((date) => map.get(date) ?? { date, paidKzt: 0, refundedKzt: 0 }),
      byType,
      byProvider,
      byBranch,
    };
  }

  // ---------- no-shows and late cancellations ----------

  async noShows(q: ReportQuery): Promise<NoShowsReport> {
    const p = await this.period(q);
    // the share is of bookings that kept or burned the visit: free cancellations are not a problem
    const from = sql`
      FROM bookings b JOIN class_sessions s ON s.id = b.session_id
      JOIN class_types c ON c.id = s.class_type_id
      JOIN trainers t ON t.id = s.trainer_id JOIN users u ON u.id = t.user_id
      JOIN users cu ON cu.id = b.user_id
      WHERE b.status IN ('attended', 'no_show', 'late_cancel') AND s.status <> 'cancelled'
        AND s.starts_at >= ${p.start} AND s.starts_at < ${p.end}
        ${this.branch(q.branchId, sql`s.branch_id`)}`;
    type Missed = { bookings: number; noShows: number; lateCancels: number };
    const [totals, byClassType, byTrainer, byHour, clients] = await Promise.all([
      this.prisma.$queryRaw<Missed[]>`SELECT ${missedSums} ${from}`,
      this.prisma.$queryRaw<Array<Named & Missed>>`
        SELECT c.id, c.name_ru AS "nameRu", c.name_kk AS "nameKk", ${missedSums}
        ${from} GROUP BY c.id ORDER BY ${missedShare} DESC, c.name_ru`,
      this.prisma.$queryRaw<Array<Named & Missed>>`
        SELECT t.id, ${trainerName} AS "nameRu", ${trainerName} AS "nameKk", ${missedSums}
        ${from} GROUP BY t.id, u.id ORDER BY ${missedShare} DESC, 2`,
      this.prisma.$queryRaw<Array<{ hour: number } & Missed>>`
        SELECT EXTRACT(HOUR FROM s.starts_at AT TIME ZONE ${p.timezone})::int AS hour, ${missedSums}
        ${from} GROUP BY 1 ORDER BY 1`,
      this.prisma.$queryRaw<NoShowsReport['clients']>`
        SELECT cu.id AS "userId",
          NULLIF(CONCAT_WS(' ', cu.first_name, cu.last_name), '') AS name,
          COUNT(*) FILTER (WHERE b.status = 'no_show')::int AS "noShows",
          COUNT(*) FILTER (WHERE b.status = 'late_cancel')::int AS "lateCancels"
        ${from} GROUP BY cu.id
        HAVING COUNT(*) FILTER (WHERE b.status <> 'attended') >= 2
        ORDER BY COUNT(*) FILTER (WHERE b.status <> 'attended') DESC, name NULLS LAST
        LIMIT ${MISSED_CLIENTS_MAX}`,
    ]);
    return { period: this.meta(p), totals: totals[0]!, byClassType, byTrainer, byHour, clients };
  }

  // ---------- clients ----------

  async clients(q: ReportQuery): Promise<ClientsReport> {
    const p = await this.period(q);
    const now = this.clock.now();
    const [active, withMembership] = await Promise.all([
      this.prisma.$queryRaw<Array<{ visits: number; isNew: boolean; clients: number }>>`
        SELECT a.visits, a."isNew", COUNT(*)::int AS clients FROM (
          SELECT b.user_id, COUNT(*)::int AS visits, NOT EXISTS (
            SELECT 1 FROM bookings b0 JOIN class_sessions s0 ON s0.id = b0.session_id
            WHERE b0.user_id = b.user_id AND b0.status = 'attended' AND s0.starts_at < ${p.start}
          ) AS "isNew"
          FROM bookings b JOIN class_sessions s ON s.id = b.session_id
          WHERE b.status = 'attended' AND s.starts_at >= ${p.start} AND s.starts_at < ${p.end}
            ${this.branch(q.branchId, sql`s.branch_id`)}
          GROUP BY b.user_id
        ) a GROUP BY 1, 2`,
      this.prisma.$queryRaw<Array<{ n: number }>>`
        SELECT COUNT(DISTINCT m.user_id)::int AS n FROM memberships m
        WHERE m.status IN ('active', 'frozen', 'pending_activation')
          AND (m.expires_at IS NULL OR m.expires_at > ${now})
          AND (m.visits_total IS NULL OR m.visits_left > 0)
          ${
            q.branchId
              ? sql`AND EXISTS (
                  SELECT 1 FROM bookings b JOIN class_sessions s ON s.id = b.session_id
                  WHERE b.user_id = m.user_id AND b.status = 'attended'
                    AND s.branch_id = ${q.branchId}::uuid
                    AND s.starts_at > ${new Date(now.getTime() - BRANCH_DAYS * 86_400_000)})`
              : Prisma.empty
          }`,
    ]);
    const total = sumBy(active, (a) => a.clients);
    const newClients = sumBy(
      active.filter((a) => a.isNew),
      (a) => a.clients,
    );
    return {
      period: this.meta(p),
      active: total,
      newClients,
      returning: total - newClients,
      withMembership: withMembership[0]!.n,
      byVisits: VISIT_BANDS.map(({ min, max }) => ({
        min,
        max,
        clients: sumBy(
          active.filter((a) => a.visits >= min && (max === null || a.visits <= max)),
          (a) => a.clients,
        ),
      })),
    };
  }

  // ---------- summary ----------

  /** The headline numbers, taken from the reports themselves so they can never disagree. */
  async summary(q: ReportQuery): Promise<SummaryReport> {
    const p = await this.period(q);
    const prev = previousPeriod(p);
    const [current, previous] = await Promise.all([
      this.metrics(q),
      this.metrics({ ...q, from: prev.from, to: prev.to }),
    ]);
    return { period: this.meta(p), previousPeriod: this.meta(prev), current, previous };
  }

  private async metrics(q: ReportQuery): Promise<SummaryMetrics> {
    const [o, v, s, n, c] = await Promise.all([
      this.occupancy(q),
      this.visits(q),
      this.sales(q),
      this.noShows(q),
      this.clients(q),
    ]);
    return {
      ...o.totals,
      visits: v.total,
      salesCount: s.totals.count,
      paidKzt: s.totals.paidKzt,
      refundedKzt: s.totals.refundedKzt,
      netKzt: s.totals.netKzt,
      activeClients: c.active,
      newClients: c.newClients,
      noShows: n.totals.noShows,
      lateCancels: n.totals.lateCancels,
    };
  }
}

/** A client belongs to a branch when she visited it within this many days. */
export const BRANCH_DAYS = 90;

const trainerName = sql`COALESCE(NULLIF(CONCAT_WS(' ', u.first_name, u.last_name), ''), '—')`;
const missedSums = sql`
  COUNT(*)::int AS bookings,
  COUNT(*) FILTER (WHERE b.status = 'no_show')::int AS "noShows",
  COUNT(*) FILTER (WHERE b.status = 'late_cancel')::int AS "lateCancels"`;
const missedShare = sql`COUNT(*) FILTER (WHERE b.status <> 'attended')::float / COUNT(*)`;
