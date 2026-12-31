import { Inject, Injectable } from '@nestjs/common';
import {
  type ExportQuery,
  type Locale,
  REPORT_KINDS,
  type ReportKind,
  type ReportQuery,
} from '@elastica/shared';
import writeExcelFile from 'write-excel-file/node';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { EXPORT_TEXTS, type ExportTexts } from './export-i18n.js';
import { ReportsService } from './reports.service.js';

type Kind = 'text' | 'int' | 'money' | 'percent' | 'date';
type Value = string | number | null;
interface Column {
  header: string;
  kind: Kind;
}
interface Table {
  title: string;
  columns: Column[];
  rows: Value[][];
}
interface Sheet {
  name: string;
  tables: Table[];
}

const FORMAT: Partial<Record<Kind, string>> = {
  int: '#,##0',
  money: '#,##0',
  percent: '0.0%',
  date: 'dd.mm.yyyy',
};

const ratio = (a: number, b: number) => (b ? a / b : null);

/**
 * A cell of a CSV file. Text that a spreadsheet would run as a formula (a client could be named
 * `=HYPERLINK(…)`) gets a leading apostrophe; numbers we computed ourselves do not.
 */
export function csvCell(v: Value, kind: Kind): string {
  if (v === null) return '';
  if (typeof v === 'number') {
    // the Russian Excel locale: decimal comma
    return kind === 'percent' ? `${(v * 100).toFixed(1).replace('.', ',')}%` : String(v);
  }
  const s = kind === 'text' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[";\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

export function toCsv(sheet: Sheet, head: string[]): string {
  const lines = [head.map((h) => csvCell(h, 'text')).join(';')];
  for (const t of sheet.tables) {
    lines.push('', csvCell(t.title, 'text'));
    lines.push(t.columns.map((c) => csvCell(c.header, 'text')).join(';'));
    for (const r of t.rows) lines.push(r.map((v, i) => csvCell(v, t.columns[i]!.kind)).join(';'));
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/** Reports as .xlsx or .csv: built from the same service calls as the screens. */
@Injectable()
export class ExportService {
  constructor(
    @Inject(ReportsService) private readonly reports: ReportsService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async build(q: ExportQuery, actorId: string) {
    const x = EXPORT_TEXTS[q.locale];
    const query: ReportQuery = { from: q.from, to: q.to, branchId: q.branchId };
    const kinds: readonly ReportKind[] = q.report === 'all' ? REPORT_KINDS : [q.report];
    const sheets: Sheet[] = [];
    for (const kind of kinds) sheets.push(await this.sheet(kind, query, x, q.locale));
    const branch = q.branchId
      ? await this.prisma.branch.findUnique({
          where: { id: q.branchId },
          select: { name: true },
        })
      : null;
    const head = [
      `${x.period}: ${ruDate(q.from)}–${ruDate(q.to)}`,
      `${x.branch}: ${branch?.name ?? x.allBranches}`,
    ];
    await this.audit.log({
      actorId,
      entity: 'report',
      entityId: q.report,
      action: 'export',
      after: { from: q.from, to: q.to, branchId: q.branchId ?? null, format: q.format },
    });
    const name = `elastica-${q.report}-${q.from}_${q.to}.${q.format}`;
    return q.format === 'csv'
      ? {
          name,
          contentType: 'text/csv; charset=utf-8',
          body: Buffer.from(toCsv(sheets[0]!, head), 'utf8'),
        }
      : {
          name,
          contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          body: await toXlsx(sheets, head),
        };
  }

  private async sheet(kind: ReportKind, q: ReportQuery, x: ExportTexts, locale: Locale) {
    const n = (r: { nameRu: string; nameKk: string }) => (locale === 'kk' ? r.nameKk : r.nameRu);
    const c = (header: string, k: Kind = 'int'): Column => ({ header, kind: k });
    const { col, table } = x;
    const tables: Table[] = [];

    if (kind === 'occupancy') {
      const r = await this.reports.occupancy(q);
      type S = typeof r.totals;
      const cols = [
        c(col.sessions),
        c(col.capacity),
        c(col.occupied),
        c(col.occupancy, 'percent'),
        c(col.attended),
        c(col.attendance, 'percent'),
      ];
      const cells = (s: S) => [
        s.sessions,
        s.capacity,
        s.occupied,
        ratio(s.occupied, s.capacity),
        s.attended,
        ratio(s.attended, s.capacity),
      ];
      for (const [title, header, rows] of [
        [table.byClassType, col.name, r.byClassType],
        [table.byTrainer, col.trainer, r.byTrainer],
        [table.byBranch, x.branch, r.byBranch],
      ] as const) {
        tables.push({
          title,
          columns: [c(header, 'text'), ...cols],
          rows: [...rows.map((row) => [n(row), ...cells(row)]), [x.total, ...cells(r.totals)]],
        });
      }
      tables.push({
        title: table.byHour,
        columns: [c(col.weekday, 'text'), c(col.hour, 'text'), ...cols],
        rows: r.byHour.map((h) => [x.weekday[h.weekday - 1]!, hourLabel(h.hour), ...cells(h)]),
      });
    } else if (kind === 'visits') {
      const r = await this.reports.visits(q);
      const add = (title: string, header: string, rows: Value[][]) =>
        tables.push({
          title,
          columns: [c(header, 'text'), c(col.visits)],
          rows: [...rows, [x.total, r.total]],
        });
      add(
        table.byClassType,
        col.name,
        r.byClassType.map((v) => [n(v), v.count]),
      );
      add(
        table.byBranch,
        x.branch,
        r.byBranch.map((v) => [n(v), v.count]),
      );
      add(
        table.byMethod,
        col.method,
        r.byMethod.map((v) => [x.method[v.method], v.count]),
      );
      tables.push({
        title: table.byDate,
        columns: [c(r.step === 'week' ? col.weekOf : col.date, 'date'), c(col.visits)],
        rows: r.points.map((v) => [v.date, v.count]),
      });
    } else if (kind === 'sales') {
      const r = await this.reports.sales(q);
      type M = typeof r.totals;
      const cols = [
        c(col.count),
        c(col.paid, 'money'),
        c(col.refundCount),
        c(col.refunded, 'money'),
        c(col.net, 'money'),
      ];
      const cells = (m: M) => [m.count, m.paidKzt, m.refundCount, m.refundedKzt, m.netKzt];
      const add = (title: string, header: string, rows: Value[][]) =>
        tables.push({
          title,
          columns: [c(header, 'text'), ...cols],
          rows: [...rows, [x.total, ...cells(r.totals)]],
        });
      add(
        table.byType,
        col.name,
        r.byType.map((v) => [n(v), ...cells(v)]),
      );
      add(
        table.byProvider,
        col.method,
        r.byProvider.map((v) => [x.provider[v.provider], ...cells(v)]),
      );
      add(
        table.byBranch,
        x.branch,
        r.byBranch.map((v) => [
          v.key === 'branch' ? (v.name ?? '—') : x.branchKey[v.key],
          ...cells(v),
        ]),
      );
      tables.push({
        title: table.byDate,
        columns: [
          c(r.step === 'week' ? col.weekOf : col.date, 'date'),
          c(col.paid, 'money'),
          c(col.refunded, 'money'),
        ],
        rows: r.points.map((v) => [v.date, v.paidKzt, v.refundedKzt]),
      });
    } else if (kind === 'no-shows') {
      const r = await this.reports.noShows(q);
      type M = typeof r.totals;
      const cols = [c(col.bookings), c(col.noShows), c(col.lateCancels), c(col.share, 'percent')];
      const cells = (m: M) => [
        m.bookings,
        m.noShows,
        m.lateCancels,
        ratio(m.noShows + m.lateCancels, m.bookings),
      ];
      const add = (title: string, header: string, rows: Value[][]) =>
        tables.push({
          title,
          columns: [c(header, 'text'), ...cols],
          rows: [...rows, [x.total, ...cells(r.totals)]],
        });
      add(
        table.byClassType,
        col.name,
        r.byClassType.map((v) => [n(v), ...cells(v)]),
      );
      add(
        table.byTrainer,
        col.trainer,
        r.byTrainer.map((v) => [n(v), ...cells(v)]),
      );
      add(
        table.byHour,
        col.hour,
        r.byHour.map((v) => [hourLabel(v.hour), ...cells(v)]),
      );
      tables.push({
        title: table.clients,
        columns: [c(col.client, 'text'), c(col.noShows), c(col.lateCancels)],
        rows: r.clients.map((v) => [v.name ?? x.deleted, v.noShows, v.lateCancels]),
      });
    } else {
      const r = await this.reports.clients(q);
      tables.push({
        title: table.totals,
        columns: [c(col.metric, 'text'), c(col.value)],
        rows: (['active', 'newClients', 'returning', 'withMembership'] as const).map((k) => [
          x.metric[k],
          r[k],
        ]),
      });
      tables.push({
        title: table.byVisits,
        columns: [c(col.visits, 'text'), c(col.clients)],
        rows: r.byVisits.map((b) => [bandLabel(b), b.clients]),
      });
    }
    return { name: x.sheet[kind], tables };
  }
}

const hourLabel = (h: number) => `${String(h).padStart(2, '0')}:00`;
const bandLabel = (b: { min: number; max: number | null }) =>
  b.max === null ? `${b.min}+` : b.min === b.max ? `${b.min}` : `${b.min}–${b.max}`;
const ruDate = (d: string) => d.split('-').reverse().join('.');

/** Numbers, percents and dates are real values with a format, so Excel can sum and sort them. */
async function toXlsx(sheets: readonly Sheet[], head: string[]): Promise<Buffer> {
  const bold = (value: string) => ({ value, type: String, fontWeight: 'bold' as const });
  const cell = (v: Value, kind: Kind) => {
    if (v === null) return null;
    if (kind === 'date')
      return { value: new Date(`${v}T00:00:00Z`), type: Date, format: FORMAT.date };
    if (typeof v === 'number') return { value: v, type: Number, format: FORMAT[kind] };
    return { value: v, type: String }; // a string cell, never a formula
  };
  return writeExcelFile(
    sheets.map((s) => {
      const width = Math.max(...s.tables.map((t) => t.columns.length));
      const data = [
        head.map(bold),
        ...s.tables.flatMap((t) => [
          [],
          [bold(t.title)],
          t.columns.map((c) => bold(c.header)),
          ...t.rows.map((r) => r.map((v, i) => cell(v, t.columns[i]!.kind))),
        ]),
      ];
      return {
        sheet: s.name,
        data,
        columns: Array.from({ length: width }, (_, i) => ({ width: i === 0 ? 34 : 18 })),
      };
    }) as Parameters<typeof writeExcelFile>[0],
  ).toBuffer();
}
