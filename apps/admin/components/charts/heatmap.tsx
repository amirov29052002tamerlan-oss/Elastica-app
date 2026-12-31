import { cn } from '@/lib/utils';

export interface HeatCell {
  row: number;
  col: number;
  /** 0..1 */
  value: number;
  text: string;
  title: string;
}

/** Weekday × hour table: one hue, darker = fuller; the number is always written in the cell. */
export function Heatmap({
  rows,
  cols,
  cells,
  caption,
}: {
  rows: Array<{ key: number; label: string }>;
  cols: Array<{ key: number; label: string }>;
  cells: HeatCell[];
  caption: string;
}) {
  const at = new Map(cells.map((c) => [`${c.row}:${c.col}`, c]));
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-0.5 text-center text-xs">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <td />
            {cols.map((c) => (
              <th key={c.key} scope="col" className="pb-1 font-normal text-muted">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <th scope="row" className="pr-2 text-left font-normal text-muted">
                {r.label}
              </th>
              {cols.map((c) => {
                const cell = at.get(`${r.key}:${c.key}`);
                if (!cell) return <td key={c.key} className="h-9 min-w-11" />;
                // the fill never gets past 60 %, so one text color stays readable on every step
                const fill = Math.round(8 + Math.min(1, cell.value) * 42);
                return (
                  <td
                    key={c.key}
                    title={cell.title}
                    className={cn('h-9 min-w-11 rounded tabular-nums')}
                    style={{
                      background: `color-mix(in oklab, var(--color-accent) ${fill}%, var(--color-surface))`,
                    }}
                  >
                    {cell.text}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
