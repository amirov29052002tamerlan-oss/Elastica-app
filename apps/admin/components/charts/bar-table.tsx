import type { ReactNode } from 'react';
import { Card } from '@/components/ui/misc';

export interface BarRow {
  key: string;
  name: ReactNode;
  /** Length of the bar, 0..1. */
  bar: number;
  cells: ReactNode[];
}

/** A chart and its table in one: names, a bar and the numbers behind it. */
export function BarTable({
  title,
  nameHeader,
  headers,
  rows,
  total,
}: {
  title: string;
  nameHeader: string;
  headers: string[];
  rows: BarRow[];
  total?: { label: string; cells: ReactNode[] };
}) {
  return (
    <Card className="overflow-x-auto">
      <h2 className="mb-3 font-semibold">{title}</h2>
      <table className="w-full text-sm">
        <thead className="text-xs text-muted">
          <tr>
            <th scope="col" className="pb-2 text-left font-normal">
              {nameHeader}
            </th>
            <td className="w-1/4 min-w-20" />
            {headers.map((h) => (
              <th key={h} scope="col" className="pb-2 pl-4 text-right font-normal">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-t border-border">
              <th scope="row" className="py-2 pr-3 text-left font-normal">
                {r.name}
              </th>
              <td className="py-2" aria-hidden>
                <div
                  className="h-3 rounded-r bg-accent"
                  style={{
                    width: `${Math.max(0, Math.min(1, r.bar)) * 100}%`,
                    minWidth: r.bar > 0 ? 2 : 0,
                  }}
                />
              </td>
              {r.cells.map((c, i) => (
                <td key={i} className="py-2 pl-4 text-right whitespace-nowrap tabular-nums">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {total ? (
          <tfoot>
            <tr className="border-t-2 border-border font-semibold">
              <th scope="row" className="py-2 text-left">
                {total.label}
              </th>
              <td />
              {total.cells.map((c, i) => (
                <td key={i} className="py-2 pl-4 text-right whitespace-nowrap tabular-nums">
                  {c}
                </td>
              ))}
            </tr>
          </tfoot>
        ) : null}
      </table>
    </Card>
  );
}
