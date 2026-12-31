'use client';

import {
  type SummaryMetrics,
  reportsClients,
  reportsNoShows,
  reportsOccupancy,
  reportsSales,
  reportsSummary,
  reportsVisits,
} from '@elastica/api-client';
import { zonedDate } from '@elastica/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useState } from 'react';
import { BarTable } from '@/components/charts/bar-table';
import { ColumnChart } from '@/components/charts/column-chart';
import { Heatmap } from '@/components/charts/heatmap';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/field';
import { Card, EmptyState, PageHeader, SkeletonRows, Tabs } from '@/components/ui/misc';
import { unwrap } from '@/lib/api';
import { fmtDate, fmtMoney } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { PRESETS, type Preset, fmtShare, presetRange, validRange } from '@/lib/report-period';
import { qk } from '@/lib/staff/queries';
import { useStaff } from '@/lib/staff/session';

const TABS = ['summary', 'occupancy', 'visits', 'sales', 'no-shows', 'clients'] as const;
type Tab = (typeof TABS)[number];
interface Params {
  from: string;
  to: string;
  branchId?: string;
}

const num = (n: number) => new Intl.NumberFormat('ru-RU').format(n);
const shortDate = (d: string) => `${d.slice(8)}.${d.slice(5, 7)}`;
const fullDate = (d: string) => fmtDate(`${d}T12:00:00Z`, 'UTC');
const hourLabel = (h: number) => `${String(h).padStart(2, '0')}:00`;
const ratio = (a: number, b: number) => (b ? a / b : 0);
const maxOf = <R,>(rows: readonly R[], f: (r: R) => number) => Math.max(1, ...rows.map(f));

/** «Отчёты» of the owner: how full the classes are, visits, sales, no-shows, clients. */
export default function ReportsPage() {
  const t = useT();
  const { tz, branches, locale, isOwner } = useStaff();
  const today = zonedDate(new Date(), tz);
  const [preset, setPreset] = useState<Preset | 'custom'>('month');
  const [range, setRange] = useState(() => presetRange('month', today));
  const [branchId, setBranchId] = useState('');
  const [tab, setTab] = useState<Tab>('summary');
  const ok = validRange(range.from, range.to);
  const params: Params = { ...range, branchId: branchId || undefined };

  if (!isOwner) return null;
  const file = (report: string, format: string) =>
    `/api/admin/reports/export?${new URLSearchParams({
      ...range,
      ...(branchId ? { branchId } : {}),
      report,
      format,
      locale,
    })}`;
  const download = (report: string, format: 'xlsx' | 'csv', label: string) => (
    <a
      href={ok ? file(report, format) : undefined}
      aria-disabled={!ok}
      download
      className="inline-flex min-h-9 items-center gap-2 rounded-xl border border-border bg-surface px-3 text-xs font-medium hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-accent aria-disabled:opacity-50"
    >
      <Download className="size-4" aria-hidden /> {label}
    </a>
  );

  return (
    <>
      <PageHeader
        title={t('reports.title')}
        actions={download('all', 'xlsx', t('reports.exportAll'))}
      >
        <p className="mt-1 text-sm text-muted">{t('reports.subtitle')}</p>
      </PageHeader>
      <div className="mb-4 grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label={t('reports.period')}>
          {(id) => (
            <Select
              id={id}
              value={preset}
              onChange={(e) => {
                const p = e.target.value as Preset | 'custom';
                setPreset(p);
                if (p !== 'custom') setRange(presetRange(p, today));
              }}
            >
              {[...PRESETS, 'custom' as const].map((p) => (
                <option key={p} value={p}>
                  {t(`reports.preset.${p}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {(['from', 'to'] as const).map((k) => (
          <Field key={k} label={t(`reports.${k}`)}>
            {(id) => (
              <Input
                id={id}
                type="date"
                value={range[k]}
                onChange={(e) => {
                  setPreset('custom');
                  setRange((r) => ({ ...r, [k]: e.target.value }));
                }}
              />
            )}
          </Field>
        ))}
        <Field label={t('reports.branch')}>
          {(id) => (
            <Select id={id} value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              <option value="">{t('reports.allBranches')}</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <Tabs
        value={tab}
        onChange={setTab}
        items={TABS.map((v) => ({ value: v, label: t(`reports.tab.${v}`) }))}
      />
      {!ok ? (
        <EmptyState title={t('reports.badPeriod')} />
      ) : (
        <>
          {tab !== 'summary' ? (
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
              <p className="max-w-2xl text-sm text-muted">{t(`reports.note.${tab}`)}</p>
              <div className="flex gap-2">
                {download(tab, 'xlsx', t('reports.excel'))}
                {download(tab, 'csv', t('reports.csv'))}
              </div>
            </div>
          ) : null}
          {tab === 'summary' ? <Summary p={params} /> : null}
          {tab === 'occupancy' ? <Occupancy p={params} /> : null}
          {tab === 'visits' ? <Visits p={params} /> : null}
          {tab === 'sales' ? <Sales p={params} /> : null}
          {tab === 'no-shows' ? <NoShows p={params} /> : null}
          {tab === 'clients' ? <Clients p={params} /> : null}
        </>
      )}
    </>
  );
}

/** Loading, error and empty states shared by the reports. */
function Report<T>({
  name,
  p,
  load,
  empty,
  children,
}: {
  name: Tab;
  p: Params;
  load: (p: Params) => Promise<{ data: T; status: number }>;
  empty?: (d: T) => boolean;
  children: (d: T) => ReactNode;
}) {
  const t = useT();
  const q = useQuery({
    queryKey: [...qk.reports, name, p],
    queryFn: () => unwrap(load(p)),
    placeholderData: keepPreviousData,
  });
  if (q.isError)
    return (
      <EmptyState
        title={t('reports.failed')}
        action={<Button onClick={() => void q.refetch()}>{t('reports.retry')}</Button>}
      />
    );
  if (!q.data) return <SkeletonRows rows={6} />;
  if (empty?.(q.data)) return <EmptyState title={t('reports.noData')} />;
  return (
    <div
      className={q.isPlaceholderData ? 'opacity-60' : undefined}
      aria-busy={q.isPlaceholderData}
      data-testid={`report-${name}`}
    >
      {children(q.data)}
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: ReactNode }) {
  return (
    <Card>
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
      {sub ? <p className="mt-1 text-xs text-muted">{sub}</p> : null}
    </Card>
  );
}

function useNamed() {
  const { locale } = useStaff();
  return (r: { nameRu: string; nameKk: string }) => (locale === 'kk' ? r.nameKk : r.nameRu);
}

function Summary({ p }: { p: Params }) {
  const t = useT();
  return (
    <Report name="summary" p={p} load={reportsSummary}>
      {(d) => {
        const tile = (label: string, f: (m: SummaryMetrics) => string) => (
          <Tile
            label={label}
            value={f(d.current)}
            sub={t('reports.vs', { value: f(d.previous) })}
          />
        );
        return (
          <>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {tile(t('reports.revenue'), (m) => fmtMoney(m.netKzt))}
              {tile(t('reports.sold'), (m) => num(m.salesCount))}
              {tile(t('reports.occupancy'), (m) => fmtShare(m.occupied, m.capacity))}
              {tile(t('reports.visits'), (m) => num(m.visits))}
              {tile(t('reports.activeClients'), (m) => num(m.activeClients))}
              {tile(t('reports.newClients'), (m) => num(m.newClients))}
              {tile(t('reports.noShows'), (m) => num(m.noShows))}
              {tile(t('reports.lateCancels'), (m) => num(m.lateCancels))}
            </div>
            <p className="mt-3 text-xs text-muted">
              {t('reports.vsNote', {
                from: fullDate(d.previousPeriod.from),
                to: fullDate(d.previousPeriod.to),
              })}
            </p>
          </>
        );
      }}
    </Report>
  );
}

function Occupancy({ p }: { p: Params }) {
  const t = useT();
  const name = useNamed();
  return (
    <Report name="occupancy" p={p} load={reportsOccupancy} empty={(d) => !d.totals.sessions}>
      {(d) => {
        type S = typeof d.totals;
        const cells = (s: S) => [
          fmtShare(s.occupied, s.capacity),
          num(s.occupied),
          num(s.capacity),
          num(s.sessions),
          fmtShare(s.attended, s.capacity),
        ];
        const headers = [
          t('reports.occupancy'),
          t('reports.occupied'),
          t('reports.capacity'),
          t('reports.sessions'),
          t('reports.attendance'),
        ];
        const table = (title: string, nameHeader: string, rows: typeof d.byClassType) => (
          <BarTable
            title={title}
            nameHeader={nameHeader}
            headers={headers}
            rows={rows.map((r) => ({
              key: r.id,
              name: name(r),
              bar: ratio(r.occupied, r.capacity),
              cells: cells(r),
            }))}
            total={{ label: t('reports.total'), cells: cells(d.totals) }}
          />
        );
        const hours = [...new Set(d.byHour.map((h) => h.hour))].sort((a, b) => a - b);
        return (
          <div className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <Tile
                label={t('reports.occupancy')}
                value={fmtShare(d.totals.occupied, d.totals.capacity)}
              />
              <Tile
                label={t('reports.attendance')}
                value={fmtShare(d.totals.attended, d.totals.capacity)}
              />
              <Tile label={t('reports.sessions')} value={num(d.totals.sessions)} />
            </div>
            <Card>
              <h2 className="mb-3 font-semibold">{t('reports.byTime')}</h2>
              <Heatmap
                caption={t('reports.byTime')}
                rows={[1, 2, 3, 4, 5, 6, 7].map((k) => ({ key: k, label: t(`weekdayShort.${k}`) }))}
                cols={hours.map((h) => ({ key: h, label: hourLabel(h) }))}
                cells={d.byHour.map((h) => ({
                  row: h.weekday,
                  col: h.hour,
                  value: ratio(h.occupied, h.capacity),
                  text: `${Math.round(ratio(h.occupied, h.capacity) * 100)}%`,
                  title: t('reports.heatCell', {
                    day: t(`weekday.${h.weekday}`),
                    hour: hourLabel(h.hour),
                    occupied: h.occupied,
                    capacity: h.capacity,
                    share: fmtShare(h.occupied, h.capacity),
                  }),
                }))}
              />
            </Card>
            {table(t('reports.byClassType'), t('reports.name'), d.byClassType)}
            {table(t('reports.byTrainer'), t('reports.trainer'), d.byTrainer)}
            {d.byBranch.length > 1
              ? table(t('reports.byBranch'), t('reports.branch'), d.byBranch)
              : null}
          </div>
        );
      }}
    </Report>
  );
}

function Timeline({
  title,
  step,
  points,
  format,
  extra,
}: {
  title: string;
  step: 'day' | 'week';
  points: Array<{ date: string; value: number; extra?: string }>;
  format: (n: number) => string;
  extra?: string;
}) {
  const t = useT();
  const full = (d: string) =>
    step === 'week' ? t('reports.weekOf', { date: fullDate(d) }) : fullDate(d);
  return (
    <Card>
      <h2 className="mb-4 font-semibold">{title}</h2>
      <ColumnChart
        label={title}
        format={format}
        points={points.map((x) => ({
          key: x.date,
          label: shortDate(x.date),
          title: full(x.date),
          value: x.value,
        }))}
      />
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-muted">{t('reports.showTable')}</summary>
        <table className="mt-2 w-full max-w-md">
          {extra ? (
            <thead className="text-xs text-muted">
              <tr>
                <th scope="col" className="text-left font-normal">
                  {t('reports.date')}
                </th>
                <th scope="col" className="text-right font-normal">
                  {t('reports.paid')}
                </th>
                <th scope="col" className="text-right font-normal">
                  {extra}
                </th>
              </tr>
            </thead>
          ) : null}
          <tbody>
            {points.map((x) => (
              <tr key={x.date} className="border-t border-border">
                <th scope="row" className="py-1 text-left font-normal">
                  {full(x.date)}
                </th>
                <td className="py-1 text-right tabular-nums">{format(x.value)}</td>
                {extra ? <td className="py-1 text-right tabular-nums">{x.extra}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </Card>
  );
}

function Visits({ p }: { p: Params }) {
  const t = useT();
  const name = useNamed();
  return (
    <Report name="visits" p={p} load={reportsVisits} empty={(d) => !d.total}>
      {(d) => {
        const table = (
          title: string,
          nameHeader: string,
          rows: Array<{ key: string; name: string; count: number }>,
        ) => (
          <BarTable
            title={title}
            nameHeader={nameHeader}
            headers={[t('reports.visits'), t('reports.share')]}
            rows={rows.map((r) => ({
              key: r.key,
              name: r.name,
              bar: r.count / maxOf(rows, (x) => x.count),
              cells: [num(r.count), fmtShare(r.count, d.total)],
            }))}
            total={{ label: t('reports.total'), cells: [num(d.total), ''] }}
          />
        );
        const named = (rows: typeof d.byBranch) =>
          rows.map((r) => ({ key: r.id, name: name(r), count: r.count }));
        return (
          <div className="flex flex-col gap-4">
            <Timeline
              title={d.step === 'week' ? t('reports.byWeek') : t('reports.byDay')}
              step={d.step}
              points={d.points.map((x) => ({ date: x.date, value: x.count }))}
              format={num}
            />
            {table(t('reports.byClassType'), t('reports.name'), named(d.byClassType))}
            <div className="grid gap-4 lg:grid-cols-2">
              {table(t('reports.byBranch'), t('reports.branch'), named(d.byBranch))}
              {table(
                t('reports.byMethod'),
                t('reports.method'),
                d.byMethod.map((m) => ({
                  key: m.method,
                  name: t(`reports.visitMethod.${m.method}`),
                  count: m.count,
                })),
              )}
            </div>
          </div>
        );
      }}
    </Report>
  );
}

function Sales({ p }: { p: Params }) {
  const t = useT();
  const name = useNamed();
  return (
    <Report
      name="sales"
      p={p}
      load={reportsSales}
      empty={(d) => !d.totals.count && !d.totals.refundCount}
    >
      {(d) => {
        type M = typeof d.totals;
        const cells = (m: M) => [
          num(m.count),
          fmtMoney(m.paidKzt),
          fmtMoney(m.refundedKzt),
          fmtMoney(m.netKzt),
        ];
        const table = (
          title: string,
          nameHeader: string,
          rows: Array<{ key: string; name: string; m: M }>,
        ) => (
          <BarTable
            title={title}
            nameHeader={nameHeader}
            headers={[
              t('reports.count'),
              t('reports.paid'),
              t('reports.refunded'),
              t('reports.net'),
            ]}
            rows={rows.map((r) => ({
              key: r.key,
              name: r.name,
              bar: r.m.netKzt / maxOf(rows, (x) => x.m.netKzt),
              cells: cells(r.m),
            }))}
            total={{ label: t('reports.total'), cells: cells(d.totals) }}
          />
        );
        return (
          <div className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <Tile label={t('reports.net')} value={fmtMoney(d.totals.netKzt)} />
              <Tile label={t('reports.paid')} value={fmtMoney(d.totals.paidKzt)} />
              <Tile label={t('reports.refunded')} value={fmtMoney(d.totals.refundedKzt)} />
            </div>
            <Timeline
              title={d.step === 'week' ? t('reports.paidByWeek') : t('reports.paidByDay')}
              step={d.step}
              points={d.points.map((x) => ({
                date: x.date,
                value: x.paidKzt,
                extra: fmtMoney(x.refundedKzt),
              }))}
              format={fmtMoney}
              extra={t('reports.refunded')}
            />
            {table(
              t('reports.byType'),
              t('reports.name'),
              d.byType.map((r) => ({ key: r.id, name: name(r), m: r })),
            )}
            {table(
              t('reports.byProvider'),
              t('reports.method'),
              d.byProvider.map((r) => ({
                key: r.provider,
                name: t(`provider.${r.provider}`),
                m: r,
              })),
            )}
            {table(
              t('reports.byBranch'),
              t('reports.branch'),
              d.byBranch.map((r) => ({
                key: r.branchId ?? r.key,
                name: r.key === 'branch' ? (r.name ?? '—') : t(`reports.${r.key}`),
                m: r,
              })),
            )}
          </div>
        );
      }}
    </Report>
  );
}

function NoShows({ p }: { p: Params }) {
  const t = useT();
  const name = useNamed();
  return (
    <Report name="no-shows" p={p} load={reportsNoShows} empty={(d) => !d.totals.bookings}>
      {(d) => {
        type M = typeof d.totals;
        const missed = (m: M) => m.noShows + m.lateCancels;
        const cells = (m: M) => [
          fmtShare(missed(m), m.bookings),
          num(m.noShows),
          num(m.lateCancels),
          num(m.bookings),
        ];
        const table = (
          title: string,
          nameHeader: string,
          rows: Array<{ key: string; name: string; m: M }>,
        ) => (
          <BarTable
            title={title}
            nameHeader={nameHeader}
            headers={[
              t('reports.missedShare'),
              t('reports.noShows'),
              t('reports.lateCancels'),
              t('reports.bookings'),
            ]}
            rows={rows.map((r) => ({
              key: r.key,
              name: r.name,
              bar: ratio(missed(r.m), r.m.bookings),
              cells: cells(r.m),
            }))}
            total={{ label: t('reports.total'), cells: cells(d.totals) }}
          />
        );
        const named = (rows: typeof d.byTrainer) =>
          rows.map((r) => ({ key: r.id, name: name(r), m: r }));
        return (
          <div className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <Tile
                label={t('reports.missedShare')}
                value={fmtShare(missed(d.totals), d.totals.bookings)}
              />
              <Tile label={t('reports.noShows')} value={num(d.totals.noShows)} />
              <Tile label={t('reports.lateCancels')} value={num(d.totals.lateCancels)} />
            </div>
            <Card>
              <h2 className="mb-3 font-semibold">{t('reports.repeat')}</h2>
              {d.clients.length ? (
                <table className="w-full text-sm">
                  <thead className="text-xs text-muted">
                    <tr>
                      <th scope="col" className="pb-2 text-left font-normal">
                        {t('reports.client')}
                      </th>
                      <th scope="col" className="pb-2 text-right font-normal">
                        {t('reports.noShows')}
                      </th>
                      <th scope="col" className="pb-2 text-right font-normal">
                        {t('reports.lateCancels')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.clients.map((c) => (
                      <tr key={c.userId} className="border-t border-border">
                        <th scope="row" className="py-2 text-left font-normal">
                          <Link href={`/clients/${c.userId}`} className="underline">
                            {c.name ?? t('reports.deleted')}
                          </Link>
                        </th>
                        <td className="py-2 text-right tabular-nums">{c.noShows}</td>
                        <td className="py-2 text-right tabular-nums">{c.lateCancels}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="text-sm text-muted">{t('reports.repeatEmpty')}</p>
              )}
            </Card>
            {table(t('reports.byClassType'), t('reports.name'), named(d.byClassType))}
            {table(t('reports.byTrainer'), t('reports.trainer'), named(d.byTrainer))}
            {table(
              t('reports.byHour'),
              t('reports.hour'),
              d.byHour.map((h) => ({ key: String(h.hour), name: hourLabel(h.hour), m: h })),
            )}
          </div>
        );
      }}
    </Report>
  );
}

function Clients({ p }: { p: Params }) {
  const t = useT();
  return (
    <Report name="clients" p={p} load={reportsClients}>
      {(d) => (
        <div className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Tile label={t('reports.activeClients')} value={num(d.active)} />
            <Tile label={t('reports.newClients')} value={num(d.newClients)} />
            <Tile label={t('reports.returning')} value={num(d.returning)} />
            <Tile label={t('reports.withMembership')} value={num(d.withMembership)} />
          </div>
          <BarTable
            title={t('reports.byVisits')}
            nameHeader={t('reports.visits')}
            headers={[t('reports.activeClients'), t('reports.share')]}
            rows={d.byVisits.map((b) => ({
              key: String(b.min),
              name: t('reports.visitsBand', {
                band:
                  b.max === null
                    ? `${b.min}+`
                    : b.min === b.max
                      ? String(b.min)
                      : `${b.min}–${b.max}`,
              }),
              bar: b.clients / maxOf(d.byVisits, (x) => x.clients),
              cells: [num(b.clients), fmtShare(b.clients, d.active)],
            }))}
          />
        </div>
      )}
    </Report>
  );
}
