import { z } from 'zod';
import { PAYMENT_PROVIDERS } from '../enums.js';
import { localeSchema, uuidSchema } from './common.js';

// Owner reports (stage 7, CLAUDE.md «Админ-панель», п. 8).

const day = z.iso.date();
const int = z.number().int();

export const REPORT_MAX_DAYS = 366;
const span = (q: { from: string; to: string }) =>
  Math.round((Date.parse(q.to) - Date.parse(q.from)) / 86_400_000) + 1;

const periodFields = {
  /** Studio dates, both included. */
  from: day,
  to: day,
  branchId: uuidSchema.optional(),
};
const checkPeriod = (q: { from: string; to: string }) => span(q) >= 1 && span(q) <= REPORT_MAX_DAYS;
const periodError = { message: `Period must be 1 to ${REPORT_MAX_DAYS} days`, path: ['to'] };

/** For the OpenAPI document (a refined schema has no shape there). */
export const reportQueryShape = z.object(periodFields);
export const reportQuerySchema = reportQueryShape.refine(checkPeriod, periodError);
export type ReportQuery = z.infer<typeof reportQuerySchema>;

export const REPORT_KINDS = ['occupancy', 'visits', 'sales', 'no-shows', 'clients'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export const exportQueryShape = z.object({
  ...periodFields,
  report: z.enum([...REPORT_KINDS, 'all']),
  format: z.enum(['xlsx', 'csv']).default('xlsx'),
  locale: localeSchema.default('ru'),
});
export const exportQuerySchema = exportQueryShape
  .refine(checkPeriod, periodError)
  .refine((q) => q.report !== 'all' || q.format === 'xlsx', {
    message: 'All reports in one file only as xlsx',
    path: ['format'],
  });
export type ExportQuery = z.infer<typeof exportQuerySchema>;

export const reportPeriodSchema = z
  .object({ from: day, to: day, timezone: z.string() })
  .meta({ id: 'ReportPeriod' });

const seats = {
  sessions: int,
  capacity: int,
  /** Visits, no-shows and bookings not marked yet: the seat was taken. */
  occupied: int,
  attended: int,
};

export const summaryMetricsSchema = z
  .object({
    ...seats,
    visits: int,
    salesCount: int,
    paidKzt: int,
    refundedKzt: int,
    netKzt: int,
    activeClients: int,
    newClients: int,
    noShows: int,
    lateCancels: int,
  })
  .meta({ id: 'SummaryMetrics' });
export type SummaryMetrics = z.infer<typeof summaryMetricsSchema>;

export const summaryReportSchema = z
  .object({
    period: reportPeriodSchema,
    previousPeriod: reportPeriodSchema,
    current: summaryMetricsSchema,
    previous: summaryMetricsSchema,
  })
  .meta({ id: 'SummaryReport' });
export type SummaryReport = z.infer<typeof summaryReportSchema>;

const named = { id: uuidSchema, nameRu: z.string(), nameKk: z.string() };

export const occupancyRowSchema = z.object({ ...named, ...seats }).meta({ id: 'OccupancyRow' });
export const occupancyReportSchema = z
  .object({
    period: reportPeriodSchema,
    totals: z.object(seats),
    byClassType: z.array(occupancyRowSchema),
    byTrainer: z.array(occupancyRowSchema),
    byBranch: z.array(occupancyRowSchema),
    /** ISO weekday (1 = Monday) and studio hour of the start. */
    byHour: z.array(z.object({ weekday: int, hour: int, ...seats })),
  })
  .meta({ id: 'OccupancyReport' });
export type OccupancyReport = z.infer<typeof occupancyReportSchema>;

const countRow = z.object({ ...named, count: int }).meta({ id: 'VisitsRow' });
export const VISIT_METHODS = ['qr', 'manual', 'qr_staff_scan', 'none'] as const;
export const visitsReportSchema = z
  .object({
    period: reportPeriodSchema,
    total: int,
    /** `week` for long periods: `date` is the Monday. */
    step: z.enum(['day', 'week']),
    points: z.array(z.object({ date: day, count: int })),
    byBranch: z.array(countRow),
    byClassType: z.array(countRow),
    byMethod: z.array(z.object({ method: z.enum(VISIT_METHODS), count: int })),
  })
  .meta({ id: 'VisitsReport' });
export type VisitsReport = z.infer<typeof visitsReportSchema>;

const money = { count: int, paidKzt: int, refundCount: int, refundedKzt: int, netKzt: int };
export const salesReportSchema = z
  .object({
    period: reportPeriodSchema,
    totals: z.object(money),
    step: z.enum(['day', 'week']),
    points: z.array(z.object({ date: day, paidKzt: int, refundedKzt: int })),
    byType: z.array(z.object({ ...named, ...money })),
    byProvider: z.array(z.object({ provider: z.enum(PAYMENT_PROVIDERS), ...money })),
    /** `online`: bought in the app. `unknown`: sold in the studio before branches were stored. */
    byBranch: z.array(
      z.object({
        key: z.enum(['branch', 'online', 'unknown']),
        branchId: uuidSchema.nullable(),
        name: z.string().nullable(),
        ...money,
      }),
    ),
  })
  .meta({ id: 'SalesReport' });
export type SalesReport = z.infer<typeof salesReportSchema>;

const missed = {
  /** Visits, no-shows and late cancellations. */
  bookings: int,
  noShows: int,
  lateCancels: int,
};
const missedRow = z.object({ ...named, ...missed }).meta({ id: 'NoShowsRow' });
export const noShowsReportSchema = z
  .object({
    period: reportPeriodSchema,
    totals: z.object(missed),
    byClassType: z.array(missedRow),
    byTrainer: z.array(missedRow),
    byHour: z.array(z.object({ hour: int, ...missed })),
    /** Two or more cases in the period, at most 200 clients. */
    clients: z.array(
      z.object({ userId: uuidSchema, name: z.string().nullable(), noShows: int, lateCancels: int }),
    ),
  })
  .meta({ id: 'NoShowsReport' });
export type NoShowsReport = z.infer<typeof noShowsReportSchema>;

export const clientsReportSchema = z
  .object({
    period: reportPeriodSchema,
    active: int,
    newClients: int,
    returning: int,
    /** Right now, not at the end of the period. */
    withMembership: int,
    /** Active clients by the number of visits in the period. */
    byVisits: z.array(z.object({ min: int, max: int.nullable(), clients: int })),
  })
  .meta({ id: 'ClientsReport' });
export type ClientsReport = z.infer<typeof clientsReportSchema>;
